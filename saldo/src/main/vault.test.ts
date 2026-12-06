import { mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { afterEach, describe, expect, it } from 'vitest'
import { atomicWrite, ensurePrivateDir, isSealed, removeWithBackups, safeRead, Vault, VaultError } from './vault'

// Syntetiska data. Inga riktiga personuppgifter.
const SAMPLE = JSON.stringify({ data: { transactions: [{ description: 'ICA Testbutik', amount: -123.45 }], settings: { touchId: true } }, onboarded: true })
const dirs: string[] = []
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'saldo-vault-'))
  dirs.push(d)
  return d
}
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })))

describe('Vault (AES-256-GCM)', () => {
  const v = new Vault(randomBytes(32))

  it('krypterar och dekrypterar', () => {
    const blob = v.seal(SAMPLE, 'data', 'p1')
    expect(isSealed(blob)).toBe(true)
    expect(blob.includes(Buffer.from('ICA Testbutik'))).toBe(false)
    expect(v.open(blob, 'data', 'p1').toString('utf8')).toBe(SAMPLE)
  })

  it('nytt nonce varje gång', () => {
    const a = v.seal(SAMPLE, 'data', 'p1')
    const b = v.seal(SAMPLE, 'data', 'p1')
    expect(a.equals(b)).toBe(false)
    expect(a.subarray(5, 17).equals(b.subarray(5, 17))).toBe(false)
  })

  it('upptäcker ändrade byte i chiffertext, tagg, nonce och huvud', () => {
    const blob = v.seal(SAMPLE, 'data', 'p1')
    for (const i of [4, 6, 20, blob.length - 1]) {
      const t = Buffer.from(blob)
      t[i] ^= 0x01
      expect(() => v.open(t, 'data', 'p1')).toThrow(VaultError)
    }
  })

  it('en fil kan inte flyttas till en annan profil eller användas som annan sorts fil', () => {
    const blob = v.seal('hemlig', 'claude-key', 'p1')
    expect(() => v.open(blob, 'claude-key', 'p2')).toThrow(/verifieras/)
    expect(() => v.open(blob, 'eb-key', 'p1')).toThrow(/verifieras/)
  })

  it('fel huvudnyckel ger fel, inte skräpdata', () => {
    const blob = v.seal(SAMPLE, 'data', 'p1')
    expect(() => new Vault(randomBytes(32)).open(blob, 'data', 'p1')).toThrow(/verifieras/)
  })

  it('kräver en 32 byte lång nyckel och känner igen äldre format', () => {
    expect(() => new Vault(randomBytes(16))).toThrow()
    expect(isSealed(Buffer.from('ENC1abc'))).toBe(false)
    expect(isSealed(Buffer.from('{"data":1}'))).toBe(false)
    expect(() => v.open(Buffer.from('ENC1' + 'x'.repeat(40)), 'data', 'p1')).toThrow(/formatet/)
  })
})

describe('filer på disk', () => {
  it('skriver atomiskt med rättigheter bara för användaren och behåller föregående version', () => {
    const d = join(tmp(), 'profiles')
    const f = join(d, 'a.bin')
    atomicWrite(f, Buffer.from('ett'), true)
    atomicWrite(f, Buffer.from('två'), true)
    expect(readFileSync(f, 'utf8')).toBe('två')
    expect(readFileSync(`${f}.prev`, 'utf8')).toBe('ett')
    if (process.platform !== 'win32') {
      expect(statSync(f).mode & 0o777).toBe(0o600)
      expect(statSync(`${f}.prev`).mode & 0o777).toBe(0o600)
      expect(statSync(d).mode & 0o777).toBe(0o700)
    }
    removeWithBackups(f)
    expect(existsSync(f) || existsSync(`${f}.prev`)).toBe(false)
  })

  it('vägrar läsa och skriva via symboliska länkar', () => {
    const d = tmp()
    const target = join(d, 'target.txt')
    writeFileSync(target, 'hemligt')
    const link = join(d, 'link.bin')
    symlinkSync(target, link)
    expect(() => safeRead(link, 1000)).toThrow(/symbolisk/)
    expect(() => atomicWrite(link, Buffer.from('x'))).toThrow(/symbolisk/)
    expect(readFileSync(target, 'utf8')).toBe('hemligt')
  })

  it('läser inte för stora filer', () => {
    const d = tmp()
    const f = join(d, 'big.bin')
    writeFileSync(f, Buffer.alloc(2000))
    expect(() => safeRead(f, 1000)).toThrow(/stor/)
    expect(safeRead(join(d, 'saknas.bin'), 1000)).toBeNull()
  })

  it('skapar privata kataloger', () => {
    const d = join(tmp(), 'x', 'y')
    ensurePrivateDir(d)
    if (process.platform !== 'win32') expect(statSync(d).mode & 0o777).toBe(0o700)
  })
})
