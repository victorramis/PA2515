import { app, safeStorage } from 'electron'
import { randomBytes } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { secLog } from './seclog'
import { atomicWrite, isSealed, safeRead, Vault, VaultError, type Purpose } from './vault'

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
let initError: VaultError | null = null

/** Linux: safeStorage-läget "basic_text" är bara en fast nyckel i koden och godtas inte. */
function backendOk(): boolean {
  if (process.platform !== 'linux') return true
  const backend = safeStorage.getSelectedStorageBackend?.()
  return !!backend && backend !== 'basic_text' && backend !== 'unknown'
}

export async function encryptionAvailable(): Promise<boolean> {
  return (await safeStorage.isAsyncEncryptionAvailable()) && backendOk()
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

async function load(): Promise<Vault> {
  if (!(await encryptionAvailable())) {
    secLog('crypto.unavailable', { platform: process.platform })
    throw new VaultError('Krypteringen via macOS nyckelring är inte tillgänglig. Saldo sparar inget okrypterat.', 'unavailable')
  }
  const file = MASTER_FILE()
  const wrapped = safeRead(file, 4096)
  if (wrapped) {
    let key: Buffer
    try {
      const r = await safeStorage.decryptStringAsync(wrapped)
      key = Buffer.from(r.result, 'base64')
      // Nyckelringen har bytt nyckel: slå in huvudnyckeln på nytt.
      if (r.shouldReEncrypt) atomicWrite(file, await safeStorage.encryptStringAsync(r.result))
    } catch {
      secLog('crypto.master-unwrap-failed', {})
      throw new VaultError('Huvudnyckeln kunde inte låsas upp med nyckelringen.', 'integrity')
    }
    if (key.length !== 32) throw new VaultError('Huvudnyckeln är skadad.', 'integrity')
    const v = new Vault(key)
    key.fill(0)
    return v
  }
  if (sealedFilesExist()) {
    secLog('crypto.master-missing', {})
    throw new VaultError('Huvudnyckeln saknas men det finns krypterade filer. Återställ vault.key från en säkerhetskopia.', 'integrity')
  }
  const key = randomBytes(32)
  const sealed = await safeStorage.encryptStringAsync(key.toString('base64'))
  // Kontrollera att nyckelringen faktiskt kan låsa upp det som just låstes innan nyckeln används.
  if (Buffer.from((await safeStorage.decryptStringAsync(sealed)).result, 'base64').compare(key) !== 0) throw new VaultError('Nyckelringen fungerar inte som väntat.', 'unavailable')
  atomicWrite(file, sealed)
  secLog('crypto.master-created', {})
  const v = new Vault(key)
  key.fill(0)
  return v
}

/** Läser eller skapar huvudnyckeln. Anropas en gång när appen startar, innan IPC registreras. */
export async function initVault(): Promise<void> {
  try {
    cached = await load()
    initError = null
  } catch (e) {
    initError = e instanceof VaultError ? e : new VaultError('Krypteringen kunde inte startas.', 'unavailable')
  }
}

export function vault(): Vault {
  if (cached) return cached
  throw initError ?? new VaultError('Krypteringen är inte startad.', 'unavailable')
}

/** Filnamn i profiles/ -> syfte och ägare. */
export function classify(name: string): { purpose: Purpose; owner: string } | null {
  const m = name.match(/^([0-9a-fA-F-]{36})(-enable-banking-key|-claude-key)?\.bin$/)
  if (!m) return null
  return { owner: m[1], purpose: m[2] === '-enable-banking-key' ? 'eb-key' : m[2] === '-claude-key' ? 'claude-key' : 'data' }
}

/**
 * Migrerar filer i äldre format (ENC1 = safeStorage direkt, eller klartext) i profiles/ till det nya
 * formatet vid start. Den nya filen verifieras innan den ersätter den gamla (atomiskt).
 */
export async function migrateLegacyFiles(): Promise<number> {
  if (!cached) return 0
  const dir = join(app.getPath('userData'), 'profiles')
  if (!existsSync(dir)) return 0
  let n = 0
  for (const f of readdirSync(dir)) {
    const c = classify(f)
    if (!c) continue
    const path = join(dir, f)
    try {
      const buf = safeRead(path, 512 * 1024 * 1024)
      if (!buf || isSealed(buf)) continue
      const plaintext = buf.subarray(0, 4).toString() !== 'ENC1'
      const text = plaintext ? buf.toString('utf8') : (await safeStorage.decryptStringAsync(buf.subarray(4))).result
      const sealed = cached.seal(text, c.purpose, c.owner)
      if (cached.open(sealed, c.purpose, c.owner).toString('utf8') !== text) throw new Error('verifiering')
      atomicWrite(path, sealed)
      secLog('storage.migrated', { purpose: c.purpose, fromPlaintext: plaintext })
      n++
    } catch {
      secLog('storage.migration-failed', { purpose: c.purpose })
    }
  }
  return n
}

/**
 * Äldre format: "ENC1" + safeStorage, eller (mycket gammalt) okrypterad text. Används bara som reserv
 * för filer som inte migrerades vid start (migrateLegacyFiles).
 */
export function legacyDecrypt(buf: Buffer): { text: string; plaintext: boolean } {
  if (buf.subarray(0, 4).toString() === 'ENC1') return { text: safeStorage.decryptString(buf.subarray(4)), plaintext: false }
  return { text: buf.toString('utf8'), plaintext: true }
}
