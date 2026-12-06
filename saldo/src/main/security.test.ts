import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { isPackaged: true, on: vi.fn() }, ipcMain: { handle: vi.fn() }, protocol: {}, session: {}, shell: { openExternal: vi.fn() }, systemPreferences: {}, powerMonitor: { on: vi.fn() }, BrowserWindow: class {}, safeStorage: {} }))

const { externalAllowed, isTrustedSender, originOf, resolveAppPath, CONTENT_SECURITY_POLICY } = await import('./security')
const { matchesRedirect, validRedirect } = await import('./enablebanking')
const { sanitize } = await import('./seclog')
const { turnRequest } = await import('./claude')

const root = mkdtempSync(join(tmpdir(), 'saldo-app-'))
mkdirSync(join(root, 'assets'))
writeFileSync(join(root, 'index.html'), '<html></html>')
writeFileSync(join(root, 'assets', 'a.js'), '1')
const outside = mkdtempSync(join(tmpdir(), 'saldo-out-'))
writeFileSync(join(outside, 'secret.txt'), 'x')
symlinkSync(join(outside, 'secret.txt'), join(root, 'assets', 'link.js'))
afterAll(() => [root, outside].forEach((d) => rmSync(d, { recursive: true, force: true })))

describe('app://-protokollet', () => {
  it('serverar filer i appkatalogen', () => {
    expect(resolveAppPath(root, 'app://saldo/')).toMatch(/index\.html$/)
    expect(resolveAppPath(root, 'app://saldo/assets/a.js')).toMatch(/a\.js$/)
  })
  it('stoppar sökvägar ut ur katalogen, fel värd och symboliska länkar', () => {
    for (const u of [
      'app://saldo/../secret.txt',
      'app://saldo/%2e%2e/%2e%2e/etc/passwd',
      'app://saldo/assets/..%2f..%2fsecret.txt',
      'app://saldo/assets%5c..%5c..%5csecret.txt',
      'app://saldo/%00index.html',
      'app://evil/index.html',
      'file:///etc/passwd',
      'app://saldo/assets/link.js',
      'app://saldo/saknas.js'
    ])
      expect(resolveAppPath(root, u), u).toBeNull()
  })
  it('har en strikt CSP', () => {
    expect(CONTENT_SECURITY_POLICY).toContain("default-src 'none'")
    expect(CONTENT_SECURITY_POLICY).toContain("script-src 'self'")
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/unsafe-eval|script-src[^;]*unsafe-inline/)
    expect(CONTENT_SECURITY_POLICY).toContain("object-src 'none'")
  })
})

describe('externa länkar', () => {
  it('tillåter bara https (och bankid: där det behövs)', () => {
    expect(externalAllowed('https://www.skatteverket.se/x')).toBe(true)
    for (const u of ['http://example.com', 'file:///etc/passwd', 'javascript:alert(1)', 'smb://server/share', 'vscode://x', 'https://user:pw@example.com', 'bankid:///?autostarttoken=x', 'inte en adress'])
      expect(externalAllowed(u), u).toBe(false)
    expect(externalAllowed('bankid:///?autostarttoken=x', { bankId: true })).toBe(true)
  })
})

describe('IPC-avsändare', () => {
  const main = { id: 1, isDestroyed: () => false } as never
  const ev = (id: number, url: string, parent: unknown = null) => ({ sender: { id } as never, senderFrame: { url, parent } as never })
  const origins = ['app://saldo']
  it('godtar bara huvudfönstrets toppram med appens ursprung', () => {
    expect(isTrustedSender(ev(1, 'app://saldo/index.html'), origins, main)).toBe(true)
    expect(isTrustedSender(ev(2, 'app://saldo/index.html'), origins, main)).toBe(false)
    expect(isTrustedSender(ev(1, 'https://www.minpension.se/'), origins, main)).toBe(false)
    expect(isTrustedSender(ev(1, 'app://saldo/index.html', {}), origins, main)).toBe(false)
    expect(isTrustedSender(ev(1, 'app://saldo.evil/index.html'), origins, main)).toBe(false)
    expect(isTrustedSender({ sender: { id: 1 } as never, senderFrame: null as never }, origins, main)).toBe(false)
    expect(isTrustedSender(ev(1, 'app://saldo/'), origins, null)).toBe(false)
  })
  it('räknar ut ursprung', () => {
    expect(originOf('app://saldo/x?y')).toBe('app://saldo')
    expect(originOf('http://localhost:5173/a')).toBe('http://localhost:5173')
    expect(originOf('::')).toBeNull()
  })
})

describe('Enable Banking-omdirigering', () => {
  it('kräver https och exakt samma adress, inte bara samma början', () => {
    expect(validRedirect('https://example.com/cb')).toBe(true)
    expect(validRedirect('http://example.com/cb')).toBe(false)
    expect(validRedirect('http://localhost:8080/cb')).toBe(true)
    expect(validRedirect('javascript:alert(1)')).toBe(false)
    expect(matchesRedirect('https://example.com/cb?code=1&state=2', 'https://example.com/cb')).toBe(true)
    expect(matchesRedirect('https://example.com.evil.net/cb?code=1', 'https://example.com')).toBe(false)
    expect(matchesRedirect('https://example.com/cb-evil?code=1', 'https://example.com/cb')).toBe(false)
  })
})

describe('säkerhetsloggen', () => {
  it('tar bort nycklar, tokens och innehåll', () => {
    const out = JSON.stringify(sanitize({ channel: 'x', key: 'sk-ant-abc', note: 'Bearer abc.def', pem: '-----BEGIN PRIVATE KEY-----', data: { amount: 1 }, other: 'sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAA' }))
    expect(out).not.toMatch(/sk-ant-a|abc\.def|BEGIN PRIVATE|amount/)
    expect(out).toContain('[omitted]')
    expect(out).toContain('[redacted]')
  })
})

describe('Claude-anrop', () => {
  const ok = { id: 't1', model: 'claude-opus-5-5', effort: 'medium', system: 's', tools: [], webSearch: false, messages: [{ role: 'user', content: 'hej' }] }
  it('godtar ett giltigt varv och avvisar okända modeller och fält', () => {
    expect(turnRequest(ok, 'r').model).toBe('claude-opus-5-5')
    expect(() => turnRequest({ ...ok, model: 'gpt-x' }, 'r')).toThrow()
    expect(() => turnRequest({ ...ok, apiKey: 'x' }, 'r')).toThrow(/okänt/)
    expect(() => turnRequest({ ...ok, id: '../x' }, 'r')).toThrow()
    expect(() => turnRequest({ ...ok, messages: 'x'.repeat(9_000_000) }, 'r')).toThrow(/stort/)
  })
})
