import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto'
import { chmodSync, closeSync, copyFileSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeSync } from 'node:fs'
import { dirname } from 'node:path'

/**
 * Krypterad lagring på disk.
 *
 * Format (version 1): "SLD2" | 0x01 | nonce (12 byte) | GCM-tagg (16 byte) | chiffertext
 * - AES-256-GCM (autentiserad: ändrade eller utbytta filer upptäcks).
 * - Varje fil har en egen nyckel som härleds med HKDF-SHA256 ur huvudnyckeln, syftet och ägaren
 *   (t.ex. "data" + profil-id). Syftet och ägaren ingår också som AAD, så en fil kan inte flyttas
 *   till en annan profil eller användas som en annan sorts fil.
 * - Nytt slumpat nonce vid varje skrivning.
 * - Huvudnyckeln (32 slumpade byte) skapas och skyddas av keystore.ts (macOS-nyckelringen via safeStorage).
 *
 * Den här modulen använder bara node:crypto och node:fs så att den kan testas utan Electron.
 */

export const MAGIC = Buffer.from('SLD2', 'ascii')
const VERSION = 1
const NONCE = 12
const TAG = 16
const HEADER = MAGIC.length + 1 + NONCE + TAG
const SALT = Buffer.from('saldo-vault-v1', 'utf8')

export type Purpose = 'index' | 'data' | 'eb-key' | 'claude-key' | 'attachment'

export class VaultError extends Error {
  constructor(
    message: string,
    readonly code: 'format' | 'integrity' | 'io' | 'unavailable' | 'too-large' | 'symlink'
  ) {
    super(message)
  }
}

export const isSealed = (b: Buffer) => b.length >= HEADER && b.subarray(0, MAGIC.length).equals(MAGIC)

const aad = (purpose: Purpose, owner: string) => Buffer.from(`saldo|v${VERSION}|${purpose}|${owner}`, 'utf8')

export class Vault {
  readonly #master: Buffer

  constructor(master: Buffer) {
    if (master.length !== 32) throw new VaultError('Huvudnyckeln måste vara 32 byte.', 'format')
    this.#master = Buffer.from(master)
  }

  #key(purpose: Purpose, owner: string): Buffer {
    return Buffer.from(hkdfSync('sha256', this.#master, SALT, `${purpose}:${owner}`, 32))
  }

  seal(plain: Buffer | string, purpose: Purpose, owner: string): Buffer {
    const key = this.#key(purpose, owner)
    const nonce = randomBytes(NONCE)
    const c = createCipheriv('aes-256-gcm', key, nonce)
    c.setAAD(aad(purpose, owner))
    const body = Buffer.concat([c.update(typeof plain === 'string' ? Buffer.from(plain, 'utf8') : plain), c.final()])
    key.fill(0)
    return Buffer.concat([MAGIC, Buffer.from([VERSION]), nonce, c.getAuthTag(), body])
  }

  open(blob: Buffer, purpose: Purpose, owner: string): Buffer {
    if (!isSealed(blob)) throw new VaultError('Filen är inte i det krypterade formatet.', 'format')
    if (blob[MAGIC.length] !== VERSION) throw new VaultError('Okänd version av det krypterade formatet.', 'format')
    const nonce = blob.subarray(MAGIC.length + 1, MAGIC.length + 1 + NONCE)
    const tag = blob.subarray(MAGIC.length + 1 + NONCE, HEADER)
    const key = this.#key(purpose, owner)
    try {
      const d = createDecipheriv('aes-256-gcm', key, nonce)
      d.setAAD(aad(purpose, owner))
      d.setAuthTag(tag)
      return Buffer.concat([d.update(blob.subarray(HEADER)), d.final()])
    } catch {
      throw new VaultError('Filen kunde inte verifieras (fel nyckel, ändrad eller skadad).', 'integrity')
    } finally {
      key.fill(0)
    }
  }
}

/** Skapar en katalog som bara den inloggade användaren kan läsa (0700). */
export function ensurePrivateDir(dir: string) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  if (lstatSync(dir).isSymbolicLink()) throw new VaultError(`${dir} är en symbolisk länk.`, 'symlink')
  try {
    chmodSync(dir, 0o700)
  } catch {
    /* t.ex. annan ägare: läsningen nedan avgör */
  }
}

/** Läser en fil som inte får vara en symbolisk länk och inte större än maxBytes. */
export function safeRead(path: string, maxBytes: number): Buffer | null {
  if (!existsSync(path)) return null
  const st = lstatSync(path)
  if (st.isSymbolicLink()) throw new VaultError('Filen är en symbolisk länk och läses inte.', 'symlink')
  if (!st.isFile()) throw new VaultError('Inte en vanlig fil.', 'io')
  if (st.size > maxBytes) throw new VaultError('Filen är för stor.', 'too-large')
  return readFileSync(path)
}

/**
 * Skriver atomiskt: först till en temporär fil (0600) som synkas till disk och sedan döps om.
 * Med keepPrevious behålls föregående version som <fil>.prev (också krypterad) för återställning.
 */
export function atomicWrite(path: string, data: Buffer, keepPrevious = false) {
  ensurePrivateDir(dirname(path))
  if (existsSync(path) && lstatSync(path).isSymbolicLink()) throw new VaultError('Målet är en symbolisk länk.', 'symlink')
  const tmp = `${path}.tmp-${randomBytes(6).toString('hex')}`
  const fd = openSync(tmp, 'wx', 0o600)
  try {
    let off = 0
    while (off < data.length) off += writeSync(fd, data, off, data.length - off)
    fsyncSync(fd)
  } catch (e) {
    closeSync(fd)
    rmSync(tmp, { force: true })
    throw e
  }
  closeSync(fd)
  try {
    if (keepPrevious && existsSync(path)) {
      copyFileSync(path, `${path}.prev`)
      chmodSync(`${path}.prev`, 0o600)
    }
    renameSync(tmp, path)
    chmodSync(path, 0o600)
  } catch (e) {
    rmSync(tmp, { force: true })
    throw e
  }
}

/** Tar bort en fil och dess tidigare version. */
export function removeWithBackups(path: string) {
  for (const p of [path, `${path}.prev`]) if (existsSync(p)) rmSync(p, { force: true })
}
