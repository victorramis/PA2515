import { app, safeStorage } from 'electron'
import { randomBytes } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { secLog } from './seclog'
import { atomicWrite, isSealed, safeRead, Vault, VaultError } from './vault'

/**
 * Huvudnyckeln för den krypterade lagringen.
 *
 * - 32 slumpade byte från node:crypto (CSPRNG).
 * - Lagras bara inslagen med Electron safeStorage. På macOS är det en AES-nyckel som ligger i
 *   inloggningsnyckelringen (posten "Saldo Safe Storage"), vars åtkomstlista är knuten till appens
 *   kodsignatur. Utan den posten går filen vault.key inte att använda.
 * - Om nyckelringen inte går att använda vägrar Saldo att läsa eller spara: ingen tyst återgång till klartext.
 * - På Linux godtas inte safeStorage-läget "basic_text" (som bara är en fast nyckel i koden).
 */

const MASTER_FILE = () => join(app.getPath('userData'), 'vault.key')

let cached: Vault | null = null

export function encryptionAvailable(): boolean {
  if (!safeStorage.isEncryptionAvailable()) return false
  if (process.platform === 'linux') {
    const backend = safeStorage.getSelectedStorageBackend?.()
    if (!backend || backend === 'basic_text' || backend === 'unknown') return false
  }
  return true
}

/** Finns det redan filer i det nya formatet? Då får ingen ny huvudnyckel skapas (de skulle bli oläsbara). */
function sealedFilesExist(): boolean {
  const dir = join(app.getPath('userData'), 'profiles')
  const files = [join(app.getPath('userData'), 'profiles.bin'), ...(existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.bin')).map((f) => join(dir, f)) : [])]
  return files.some((f) => {
    try {
      const b = safeRead(f, 512 * 1024 * 1024)
      return !!b && isSealed(b)
    } catch {
      return false
    }
  })
}

export function vault(): Vault {
  if (cached) return cached
  if (!encryptionAvailable()) {
    secLog('crypto.unavailable', { platform: process.platform })
    throw new VaultError('Krypteringen via macOS nyckelring är inte tillgänglig. Saldo sparar inget okrypterat.', 'unavailable')
  }
  const file = MASTER_FILE()
  const wrapped = safeRead(file, 4096)
  if (wrapped) {
    let key: Buffer
    try {
      key = Buffer.from(safeStorage.decryptString(wrapped), 'base64')
    } catch {
      secLog('crypto.master-unwrap-failed', {})
      throw new VaultError('Huvudnyckeln kunde inte låsas upp med nyckelringen.', 'integrity')
    }
    if (key.length !== 32) throw new VaultError('Huvudnyckeln är skadad.', 'integrity')
    cached = new Vault(key)
    key.fill(0)
    return cached
  }
  if (sealedFilesExist()) {
    secLog('crypto.master-missing', {})
    throw new VaultError('Huvudnyckeln saknas men det finns krypterade filer. Återställ vault.key från en säkerhetskopia.', 'integrity')
  }
  const key = randomBytes(32)
  const sealed = safeStorage.encryptString(key.toString('base64'))
  // Kontrollera att nyckelringen faktiskt kan låsa upp det som just låstes innan nyckeln används.
  if (Buffer.from(safeStorage.decryptString(sealed), 'base64').compare(key) !== 0) throw new VaultError('Nyckelringen fungerar inte som väntat.', 'unavailable')
  atomicWrite(file, sealed)
  secLog('crypto.master-created', {})
  cached = new Vault(key)
  key.fill(0)
  return cached
}

/** Äldre format: "ENC1" + safeStorage, eller (mycket gammalt) okrypterad text. */
export function legacyDecrypt(buf: Buffer): { text: string; plaintext: boolean } {
  if (buf.subarray(0, 4).toString() === 'ENC1') return { text: safeStorage.decryptString(buf.subarray(4)), plaintext: false }
  return { text: buf.toString('utf8'), plaintext: true }
}

export const legacyFormatExists = (path: string) => {
  try {
    const b = existsSync(path) ? readFileSync(path) : null
    return !!b && !isSealed(b)
  } catch {
    return false
  }
}
