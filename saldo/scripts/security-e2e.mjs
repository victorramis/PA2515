#!/usr/bin/env node
/**
 * Säkerhetstest mot den riktiga Electron-appen (utvecklingsbygget i out/). Bara syntetiska data.
 *
 *   npm run build
 *   # Linux (CI/container): virtuell skärm och en riktig nyckelring för safeStorage
 *   xvfb-run -a dbus-run-session -- sh -c 'printf test | gnome-keyring-daemon --unlock --components=secrets >/dev/null; node scripts/security-e2e.mjs'
 *   # macOS: node scripts/security-e2e.mjs
 *
 * Kräver Playwright (require('playwright')). Skriver bara i en tillfällig katalog.
 */
import { createRequire } from 'node:module'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const require = createRequire(import.meta.url)
const { _electron: electron } = require('playwright')
const ROOT = resolve(new URL('..', import.meta.url).pathname)
const MAIN = join(ROOT, 'out/main/index.js')

let failed = 0
const results = []
const check = (name, ok, info = '') => {
  results.push({ name, ok })
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`)
}

const SYNTH = { merchant: 'TESTBUTIKEN SYNTETISK AB', name: 'Alex Testsson' }
const appData = (touchId) => JSON.stringify({
  onboarded: true,
  data: { version: 1, settings: { touchId, lockAfter: '5 minuter' }, accounts: [], categories: [], transactions: [{ id: 't1', date: '2026-11-01', description: SYNTH.merchant, amount: -123 }] }
})

/** userData på Linux = $XDG_CONFIG_HOME/<appnamn>. */
function userDataOf(cfg) {
  for (const n of ['Saldo', 'saldo']) if (existsSync(join(cfg, n))) return join(cfg, n)
  return join(cfg, 'Saldo')
}

async function launch(cfg) {
  // Som root (container) kräver Chromium --no-sandbox; OS-sandlådan testas då inte, bara Electrons sandbox-läge.
  const extra = process.getuid?.() === 0 ? ['--no-sandbox'] : []
  // Linux: använd Secret Service (gnome-keyring) för safeStorage, inte "basic_text" (som Saldo vägrar).
  if (process.platform === 'linux') extra.push('--password-store=gnome-libsecret')
  const app = await electron.launch({ executablePath: require(join(ROOT, 'node_modules/electron')), args: [...extra, ROOT], env: { ...process.env, XDG_CONFIG_HOME: cfg, ELECTRON_RENDERER_URL: '' } })
  // Externa länkar ska inte öppnas på riktigt i testet: registrera anropen i stället.
  await app.evaluate(({ shell }) => {
    globalThis.__opened = []
    shell.openExternal = async (u) => void globalThis.__opened.push(u)
  })
  const win = await app.firstWindow()
  await win.waitForLoadState('domcontentloaded')
  await win.waitForFunction(() => !!window.saldo, null, { timeout: 15000 })
  return { app, win }
}

const cfg = mkdtempSync(join(tmpdir(), 'saldo-e2e-'))
const cfgLegacy = mkdtempSync(join(tmpdir(), 'saldo-e2e-legacy-'))
try {
  // ---------------------------------------------------------------- Fönster och renderer
  let { app, win } = await launch(cfg)
  check('laddas från app://saldo', win.url().startsWith('app://saldo/'), win.url())

  const prefs = await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0]
    const p = w.webContents.getLastWebPreferences()
    return { sandbox: p.sandbox, contextIsolation: p.contextIsolation, nodeIntegration: p.nodeIntegration, webSecurity: p.webSecurity, allowRunningInsecureContent: p.allowRunningInsecureContent, webviewTag: p.webviewTag }
  })
  check('sandbox, contextIsolation, webSecurity på; nodeIntegration, osäkert innehåll och webview av', prefs.sandbox === true && prefs.contextIsolation === true && prefs.nodeIntegration === false && prefs.webSecurity !== false && !prefs.allowRunningInsecureContent && !prefs.webviewTag, JSON.stringify(prefs))

  const env = await win.evaluate(() => ({
    require: typeof require,
    process: typeof process,
    module: typeof module,
    bridgeKeys: Object.keys(window.saldo).sort(),
    hasIpc: JSON.stringify(Object.keys(window.saldo)).includes('ipc') || typeof window.ipcRenderer !== 'undefined',
    frozen: (() => {
      try {
        window.saldo.profiles.list = () => 'hijack'
      } catch {
        /* contextBridge-objekt är frysta */
      }
      return window.saldo.profiles.list.toString().includes('hijack') === false
    })()
  }))
  check('ingen Node i renderer (require/process/module saknas)', env.require === 'undefined' && env.process === 'undefined' && env.module === 'undefined', JSON.stringify(env))
  check('preload exponerar inte ipcRenderer, bryggan går inte att skriva över', !env.hasIpc && env.frozen)

  const csp = await win.evaluate(async () => (await fetch('/index.html')).headers.get('content-security-policy'))
  check('CSP-huvud på appens sidor', !!csp && csp.includes("script-src 'self'") && csp.includes("default-src 'none'"), csp ?? 'saknas')

  // eval kan inte provas via Playwright: DevTools-protokollets evaluate undantas från CSP. Policyn kontrolleras i stället.
  check('CSP tillåter inte eval eller inline-skript', !!csp && !/unsafe-eval/.test(csp) && !/script-src[^;]*unsafe-inline/.test(csp))

  const inlineBlocked = await win.evaluate(async () => {
    window.__inl = 0
    const s = document.createElement('script')
    s.textContent = 'window.__inl = 1'
    document.body.appendChild(s)
    await new Promise((r) => setTimeout(r, 100))
    return window.__inl === 0
  })
  check('injicerat inline-skript körs inte', inlineBlocked)

  const remoteScript = await win.evaluate(async () => {
    window.__rem = 0
    const s = document.createElement('script')
    s.src = 'https://example.com/x.js'
    const done = new Promise((r) => ((s.onerror = () => r('blocked')), (s.onload = () => r('loaded'))))
    document.body.appendChild(s)
    return Promise.race([done, new Promise((r) => setTimeout(() => r('timeout'), 3000))])
  })
  check('externa skript laddas inte', remoteScript !== 'loaded', remoteScript)

  const traversal = await win.evaluate(async () => {
    const out = []
    for (const p of ['/../../../../etc/passwd', '/%2e%2e/%2e%2e/%2e%2e/etc/passwd', '/assets/..%2f..%2f..%2fetc%2fpasswd']) {
      try {
        const r = await fetch(p)
        out.push(r.status)
      } catch {
        out.push('err')
      }
    }
    try {
      await fetch('file:///etc/passwd')
      out.push('file-ok')
    } catch {
      out.push('file-blocked')
    }
    return out
  })
  check('app:// och file:// släpper inte ut filer utanför appen', !traversal.includes(200) && traversal.includes('file-blocked'), JSON.stringify(traversal))

  // Navigering och nya fönster
  await win.evaluate(() => {
    window.open('file:///etc/passwd')
    window.open('javascript:alert(1)')
    window.open('https://example.com/ok')
  })
  await win.evaluate(() => {
    location.href = 'https://evil.example/'
  })
  await new Promise((r) => setTimeout(r, 800))
  const nav = await app.evaluate(({ BrowserWindow }) => ({ windows: BrowserWindow.getAllWindows().length, url: BrowserWindow.getAllWindows()[0].webContents.getURL(), opened: globalThis.__opened }))
  check('navigering bort från appen stoppas', nav.url.startsWith('app://saldo/'), nav.url)
  check('inga nya fönster; bara https öppnas externt', nav.windows === 1 && nav.opened.every((u) => u.startsWith('https://')) && !nav.opened.some((u) => u.startsWith('file:') || u.startsWith('javascript:')), JSON.stringify(nav.opened))

  // Behörigheter
  const perms = await win.evaluate(async () => {
    const out = {}
    try {
      await navigator.mediaDevices.getUserMedia({ video: true })
      out.camera = 'granted'
    } catch {
      out.camera = 'denied'
    }
    out.notification = await Notification.requestPermission()
    out.geo = await new Promise((r) => navigator.geolocation.getCurrentPosition(() => r('granted'), () => r('denied'), { timeout: 3000 }))
    return out
  })
  check('kamera, notiser och plats nekas', perms.camera === 'denied' && perms.notification !== 'granted' && perms.geo === 'denied', JSON.stringify(perms))

  // IPC-validering
  const ipc = await win.evaluate(async () => {
    const r = {}
    try {
      await window.saldo.profiles.open('../../etc/passwd')
      r.traversal = 'accepted'
    } catch (e) {
      r.traversal = String(e.message).includes('Ogiltiga') ? 'rejected' : String(e.message)
    }
    try {
      await window.saldo.pickFile(['../x'])
      r.ext = 'accepted'
    } catch {
      r.ext = 'rejected'
    }
    try {
      await window.saldo.claude.turn({ id: 'x', model: 'claude-opus-5-5', effort: 'medium', system: '', tools: [], webSearch: false, messages: [], apiKey: 'x' })
      r.extra = 'accepted'
    } catch {
      r.extra = 'rejected'
    }
    try {
      await window.saldo.saveState('{}')
      r.noProfile = 'accepted'
    } catch {
      r.noProfile = 'rejected'
    }
    return r
  })
  check('IPC avvisar ogiltiga argument och okända fält', ipc.traversal === 'rejected' && ipc.ext === 'rejected' && ipc.extra === 'rejected', JSON.stringify(ipc))
  check('IPC kräver vald användare', ipc.noProfile === 'rejected')

  // En annan avsändare (t.ex. ett komprometterat fönster med samma preload) nekas.
  const foreign = await app.evaluate(async ({ BrowserWindow }, preload) => {
    const w = new BrowserWindow({ show: false, webPreferences: { preload, sandbox: true, contextIsolation: true } })
    await w.loadURL('data:text/html,<p>x</p>')
    const r = await w.webContents.executeJavaScript('window.saldo.profiles.list().then(() => "accepted", (e) => "rejected")')
    w.destroy()
    return r
  }, join(ROOT, 'out/preload/index.js'))
  check('IPC från annat fönster/ursprung nekas', foreign === 'rejected', foreign)

  // ---------------------------------------------------------------- Lagring
  const created = await win.evaluate(async (data) => {
    const p = await window.saldo.profiles.create('Alex Testsson')
    const o = await window.saldo.profiles.open(p.id)
    await window.saldo.saveState(data)
    return { id: p.id, open: o }
  }, appData(false))
  const ud = userDataOf(cfg)
  if (process.env.E2E_DEBUG) console.log(require('node:child_process').execSync(`find ${cfg} -maxdepth 3 | head -40`).toString())
  const dataFile = join(ud, 'profiles', `${created.id}.bin`)
  const blob = readFileSync(dataFile)
  check('datafilen är krypterad (SLD2) och innehåller inte klartext', blob.subarray(0, 4).toString() === 'SLD2' && !blob.includes(Buffer.from(SYNTH.merchant)))
  check('datafil 0600, katalog 0700, vault.key 0600', (statSync(dataFile).mode & 0o777) === 0o600 && (statSync(join(ud, 'profiles')).mode & 0o777) === 0o700 && (statSync(join(ud, 'vault.key')).mode & 0o777) === 0o600)
  const idx = readFileSync(join(ud, 'profiles.bin'))
  check('användarlistan är krypterad, ingen profiles.json', idx.subarray(0, 4).toString() === 'SLD2' && !idx.includes(Buffer.from('Alex')) && !existsSync(join(ud, 'profiles.json')))

  // ---------------------------------------------------------------- Bilagor och PDF-export
  // Fildialogerna ersätts i main så att testet kan välja filer (gränssnittet kan aldrig ange sökvägar).
  const files = mkdtempSync(join(tmpdir(), 'saldo-e2e-files-'))
  const receipt = join(files, 'kvitto.pdf')
  writeFileSync(receipt, '%PDF-1.4\n% SYNTETISKT KVITTO TESTBUTIKEN\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n')
  const fake = join(files, 'inte-en.pdf')
  writeFileSync(fake, 'detta är text, inte en pdf')
  const setPick = (p) => app.evaluate(({ dialog }, f) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] })
  }, p)
  await setPick(receipt)
  const att = await win.evaluate(async () => {
    const a = await window.saldo.attachments.add()
    const r = await window.saldo.attachments.read(a.id)
    return { a, mime: r.mime, text: new TextDecoder().decode(r.data) }
  })
  const attDir = join(ud, 'profiles', `${created.id}-files`)
  const attFile = join(attDir, `${att.a.id}.bin`)
  const attBlob = readFileSync(attFile)
  check('bilaga lagras krypterad (SLD2, 0600, katalog 0700) och kan läsas tillbaka', attBlob.subarray(0, 4).toString() === 'SLD2' && !attBlob.includes(Buffer.from('SYNTETISKT KVITTO')) && (statSync(attFile).mode & 0o777) === 0o600 && (statSync(attDir).mode & 0o777) === 0o700 && att.mime === 'application/pdf' && att.text.includes('SYNTETISKT KVITTO'), JSON.stringify({ mime: att.mime, name: att.a.name }))
  await setPick(fake)
  // En kopia av en bilaga under ett annat id ska inte gå att läsa (id:t ingår i AAD).
  const otherId = '11111111-2222-4333-8444-555555555555'
  writeFileSync(join(attDir, `${otherId}.bin`), attBlob, { mode: 0o600 })
  const attNeg = await win.evaluate(async (other) => {
    const out = {}
    const t = async (k, f) => {
      try {
        await f()
        out[k] = 'accepted'
      } catch {
        out[k] = 'rejected'
      }
    }
    await t('fakeType', () => window.saldo.attachments.add())
    await t('traversal', () => window.saldo.attachments.read('../../profiles.bin'))
    await t('missing', () => window.saldo.attachments.read('99999999-9999-4999-8999-999999999999'))
    await t('swapped', () => window.saldo.attachments.read(other))
    await t('badPrune', () => window.saldo.attachments.prune(['../x']))
    out.pruned = await window.saldo.attachments.prune([])
    return out
  }, otherId)
  check('bilagor: fel filtyp, sökvägar, utbytta filer och ogiltiga id nekas', attNeg.fakeType === 'rejected' && attNeg.traversal === 'rejected' && attNeg.missing === 'rejected' && attNeg.swapped === 'rejected' && attNeg.badPrune === 'rejected', JSON.stringify(attNeg))
  check('bilagor som ingen transaktion pekar på tas bort', attNeg.pruned === 2 && !existsSync(attFile) && !existsSync(join(attDir, `${otherId}.bin`)), JSON.stringify(attNeg))

  const pdfOut = join(files, 'rapport.pdf')
  await app.evaluate(({ dialog }, f) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: f })
  }, pdfOut)
  const rep = await win.evaluate(async () => {
    const out = {}
    try {
      await window.saldo.saveReportPdf('../../etc/x.pdf')
      out.bad = 'accepted'
    } catch {
      out.bad = 'rejected'
    }
    out.path = await window.saldo.saveReportPdf('Saldo-rapport-2026-11.pdf')
    return out
  })
  check('rapport-PDF: bara giltiga filnamn, filen skrivs med 0600', rep.bad === 'rejected' && existsSync(pdfOut) && readFileSync(pdfOut).subarray(0, 5).toString() === '%PDF-' && (statSync(pdfOut).mode & 0o777) === 0o600, JSON.stringify(rep))
  rmSync(files, { recursive: true, force: true })

  // Lås: med Touch ID på (ingen Touch ID här: låset kan inte bindas men main ska ändå blockera när det är låst)
  const lockRes = await win.evaluate(async (data) => {
    await window.saldo.saveState(data)
    const locked = await window.saldo.auth.lock('user')
    await new Promise((r) => setTimeout(r, 3500))
    const r = { locked }
    try {
      await window.saldo.saveState(data)
      r.save = 'accepted'
    } catch {
      r.save = 'rejected'
    }
    try {
      await window.saldo.claude.keyStatus()
      r.claude = 'accepted'
    } catch {
      r.claude = 'rejected'
    }
    const reopened = await window.saldo.profiles.list().then((l) => window.saldo.profiles.open(l.profiles[0].id))
    r.openLocked = reopened.locked && reopened.data === null
    const u = await window.saldo.auth.unlock()
    r.unlock = u.ok && typeof u.data === 'string'
    return r
  }, appData(true))
  check('låst: sparande (efter respitid) och Claude nekas i main', lockRes.locked === true && lockRes.save === 'rejected' && lockRes.claude === 'rejected', JSON.stringify(lockRes))
  check('låst användare öppnas utan data; data skickas först efter upplåsning', lockRes.openLocked && lockRes.unlock, JSON.stringify(lockRes))

  const logFile = join(ud, 'logs', 'security.log')
  const log = existsSync(logFile) ? readFileSync(logFile, 'utf8') : ''
  check('säkerhetsloggen finns (0600) och registrerar nekade anrop', log.includes('ipc.invalid-input') && log.includes('ipc.rejected-sender') && (statSync(logFile).mode & 0o777) === 0o600)
  check('säkerhetsloggen innehåller inga data eller namn', !log.includes(SYNTH.merchant) && !log.includes('Alex') && !log.includes('Testsson'))

  // Föregående version och manipulering
  check('föregående version sparas krypterad (.prev)', existsSync(`${dataFile}.prev`) && readFileSync(`${dataFile}.prev`).subarray(0, 4).toString() === 'SLD2')
  await app.close()

  const tampered = Buffer.from(readFileSync(dataFile))
  tampered[tampered.length - 5] ^= 0xff
  writeFileSync(dataFile, tampered)
  ;({ app, win } = await launch(cfg))
  const t = await win.evaluate(async (data) => {
    const l = await window.saldo.profiles.list()
    await window.saldo.profiles.open(l.profiles[0].id)
    const u = await window.saldo.auth.unlock()
    let save = 'accepted'
    try {
      await window.saldo.saveState(data)
    } catch {
      save = 'rejected'
    }
    return { error: u.ok ? u.error : 'locked', save }
  }, appData(false))
  check('manipulerad datafil upptäcks och skrivs inte över', t.error === 'unreadable' && t.save === 'rejected' && readFileSync(dataFile).equals(tampered), JSON.stringify(t))

  // Ett äldre ENC1-blob skapat med safeStorage, för migreringstestet.
  const legacyBlob = await app.evaluate(({ safeStorage }, text) => Buffer.concat([Buffer.from('ENC1'), safeStorage.encryptString(text)]).toString('base64'), appData(false))
  await app.close()

  // ---------------------------------------------------------------- Migrering från äldre format
  const legacyUd = join(cfgLegacy, 'Saldo')
  mkdirSync(join(legacyUd, 'profiles'), { recursive: true })
  const lid = '11111111-2222-4333-8444-555555555555'
  writeFileSync(join(legacyUd, 'profiles.json'), JSON.stringify({ profiles: [{ id: lid, name: 'Kim Testsson', color: '#2E7D8C', createdAt: '2026-01-01' }], last: lid }))
  writeFileSync(join(legacyUd, 'profiles', `${lid}.bin`), Buffer.from(legacyBlob, 'base64'))
  writeFileSync(join(legacyUd, 'profiles', `${lid}-claude-key.bin`), 'sk-ant-api03-SYNTHETICKEYFORTESTINGONLY0000')
  chmodSync(join(legacyUd, 'profiles.json'), 0o644)
  ;({ app, win } = await launch(cfgLegacy))
  const mig = await win.evaluate(async (id) => {
    const l = await window.saldo.profiles.list()
    const o = await window.saldo.profiles.open(id)
    const k = await window.saldo.claude.keyStatus()
    return { names: l.profiles.map((p) => p.name), hasData: typeof o.data === 'string' && o.data.includes('TESTBUTIKEN'), key: k }
  }, lid)
  const migratedData = readFileSync(join(legacyUd, 'profiles', `${lid}.bin`))
  const migratedKey = readFileSync(join(legacyUd, 'profiles', `${lid}-claude-key.bin`))
  check('äldre data (ENC1) och användarlista (klartext) migreras utan dataförlust', mig.names[0] === 'Kim Testsson' && mig.hasData && migratedData.subarray(0, 4).toString() === 'SLD2' && !existsSync(join(legacyUd, 'profiles.json')), JSON.stringify(mig))
  check('okrypterad äldre API-nyckel krypteras vid första läsning', mig.key.configured && migratedKey.subarray(0, 4).toString() === 'SLD2' && !migratedKey.includes(Buffer.from('sk-ant')))
  await app.close()
} catch (e) {
  failed++
  console.log('FAIL  oväntat fel:', e)
} finally {
  if (!process.env.E2E_DEBUG) rmSync(cfg, { recursive: true, force: true })
  rmSync(cfgLegacy, { recursive: true, force: true })
}

console.log(`\n${results.filter((r) => r.ok).length}/${results.length} kontroller godkända`)
process.exit(failed ? 1 : 0)
