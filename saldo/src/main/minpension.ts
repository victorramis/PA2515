import { app, BrowserWindow, dialog, session, type WebContents } from 'electron'
import { writeFileSync } from 'node:fs'
import { activeProfile } from './profiles'
import { reauth } from './auth'
import { CHILD_WINDOW_OPTIONS, detachOnClose } from './child-window'
import { secLog } from './seclog'
import { handle, openExternalSafe } from './security'
import { buildResult, extractPage, type CapturedJson, type PageSnapshot, type ReadResult } from '../shared/minpension'

/**
 * minPension-fönstret. Användaren loggar in själv med BankID; Saldo ser aldrig inloggningen.
 * - Tillfällig, icke-persistent session som rensas när fönstret stängs.
 * - JSON-svar från *.minpension.se fångas (bara i minnet) så att värdena kan läsas exakt.
 * - Inget sparas förrän användaren har granskat och tryckt Spara i appen.
 */

// SALDO_MINPENSION_URL används bara för test mot en lokal kopia av sidan.
// Bara i utvecklingsläge: i den paketerade appen går det inte att peka om fönstret.
const START_URL = (!app.isPackaged && process.env.SALDO_MINPENSION_URL) || 'https://www.minpension.se/'
const MAX_BODIES = 300
const MAX_BODY = 3_000_000

let win: BrowserWindow | null = null
let captured: CapturedJson[] = []
let lastPage: PageSnapshot | null = null
let poll: ReturnType<typeof setInterval> | null = null

const isMinPension = (url: string) => {
  try {
    const u = new URL(url)
    if (!app.isPackaged && process.env.SALDO_MINPENSION_URL && u.origin === new URL(process.env.SALDO_MINPENSION_URL).origin) return true
    return u.protocol === 'https:' && /(^|\.)minpension\.se$/i.test(u.hostname)
  } catch {
    return false
  }
}

function send(owner: WebContents | null, event: 'navigated' | 'closed' | 'found', payload?: unknown) {
  if (owner && !owner.isDestroyed()) owner.send('minpension:event', event, payload)
}

function captureJson(wc: WebContents) {
  const dbg = wc.debugger
  try {
    dbg.attach('1.3')
  } catch {
    return // redan kopplad eller DevTools öppet: avläsningen faller tillbaka på sidans text
  }
  dbg.sendCommand('Network.enable', { maxResourceBufferSize: MAX_BODY, maxTotalBufferSize: MAX_BODY * 20 }).catch(() => undefined)
  const pending = new Map<string, string>()
  dbg.on('message', async (_e, method, params) => {
    if (method === 'Network.responseReceived') {
      const r = params.response
      if (isMinPension(r.url) && /json/i.test(r.mimeType ?? '') && r.status < 400) pending.set(params.requestId, r.url)
    } else if (method === 'Network.loadingFinished' && pending.has(params.requestId)) {
      const url = pending.get(params.requestId)!
      pending.delete(params.requestId)
      try {
        const res = await dbg.sendCommand('Network.getResponseBody', { requestId: params.requestId })
        const text = res.base64Encoded ? Buffer.from(res.body, 'base64').toString('utf8') : res.body
        if (text.length > MAX_BODY) return
        const body = JSON.parse(text)
        captured.push({ url, body })
        if (captured.length > MAX_BODIES) captured.shift()
      } catch {
        /* inte JSON eller redan borta */
      }
    }
  })
}

async function readPage(): Promise<PageSnapshot | null> {
  if (!win || win.isDestroyed()) return null
  // Läs alla ramar, inte bara huvudsidan (inloggade vyer kan ligga i iframes).
  const frames = win.webContents.mainFrame.framesInSubtree.filter((f) => isMinPension(f.url))
  const code = `(${extractPage.toString()})()`
  const snaps: PageSnapshot[] = []
  for (const f of frames.length ? frames : [win.webContents.mainFrame]) {
    try {
      snaps.push((await f.executeJavaScript(code)) as PageSnapshot)
    } catch {
      /* ram utan åtkomst */
    }
  }
  if (!snaps.length) return null
  return {
    url: snaps[0].url,
    title: snaps[0].title,
    blocks: snaps.flatMap((s) => s.blocks),
    text: snaps.map((s) => s.text).join('\n')
  }
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname
  } catch {
    return 'okänd adress'
  }
}

const isHttps = (url: string) => {
  if (isMinPension(url)) return true
  try {
    return new URL(url).protocol === 'https:'
  } catch {
    return false
  }
}

/**
 * Navigeringsregler för inloggningsfönstret och dess eventuella popup-fönster (inloggningstjänster
 * öppnar ibland BankID i ett eget fönster). Popup-fönster delar den tillfälliga sessionen, så att
 * inloggningen gäller i minPension-fönstret, och har samma begränsningar.
 */
function guardLoginContents(wc: WebContents, part: Electron.Session, parent: BrowserWindow) {
  const bankId = (url: string) => {
    if (!/^bankid:/i.test(url)) return false
    openExternalSafe(url, { bankId: true })
    return true
  }
  const block = (ev: { preventDefault(): void }, url: string) => {
    if (bankId(url)) {
      ev.preventDefault()
      return
    }
    if (isHttps(url)) return
    ev.preventDefault()
    let scheme = 'ogiltig'
    try {
      scheme = new URL(url).protocol
    } catch {
      /* ogiltig */
    }
    secLog('nav.blocked', { window: 'minpension', scheme })
  }
  wc.on('will-navigate', block)
  wc.on('will-redirect', block)
  wc.on('will-frame-navigate', (ev) => {
    if (!ev.isMainFrame) block(ev, ev.url)
  })
  wc.on('will-attach-webview', (ev) => ev.preventDefault())
  wc.setWindowOpenHandler(({ url }) => {
    if (bankId(url)) return { action: 'deny' }
    if (!isHttps(url)) {
      secLog('nav.blocked', { window: 'minpension-popup' })
      return { action: 'deny' }
    }
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        parent,
        width: 760,
        height: 760,
        ...CHILD_WINDOW_OPTIONS,
        autoHideMenuBar: true,
        webPreferences: { session: part, contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, allowRunningInsecureContent: false, webviewTag: false, devTools: !app.isPackaged, spellcheck: false }
      }
    }
  })
  wc.on('did-create-window', (child) => {
    guardLoginContents(child.webContents, part, parent)
    child.webContents.on('did-navigate', (_ev, url) => !child.isDestroyed() && child.setTitle(`Logga in via ${hostOf(url)}`))
    child.on('page-title-updated', (ev) => ev.preventDefault())
  })
}

function close() {
  if (win && !win.isDestroyed()) win.close()
}

export function registerMinPension(getMain: () => BrowserWindow | null, guards: (() => void)[]) {
  handle('minpension:open', [], async (e) => {
    const owner = e.sender
    if (win && !win.isDestroyed()) {
      win.focus()
      return
    }
    captured = []
    lastPage = null
    const part = session.fromPartition(`minpension-${Date.now()}`, { cache: false })
    win = new BrowserWindow({
      width: 1180,
      height: 860,
      minWidth: 900,
      minHeight: 640,
      parent: getMain() ?? undefined,
      ...CHILD_WINDOW_OPTIONS,
      title: 'minPension – logga in',
      webPreferences: { session: part, contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, allowRunningInsecureContent: false, webviewTag: false, devTools: !app.isPackaged, spellcheck: false }
    })
    detachOnClose(win, getMain)
    const wc = win.webContents
    const loginWin = win
    // Inloggningen (BankID med QR-kod) kan gå via en inloggningstjänst på en annan domän än minpension.se.
    // Den måste ske i det här fönstret och i den här sessionen, annars hamnar inloggningen i den vanliga
    // webbläsaren och fönstret förblir utloggat. Därför får fönstret visa https-sidor, som bankfönstret.
    // Allt annat stoppas; bankid:// öppnas i BankID-appen. Värden läses fortfarande bara från minpension.se.
    guardLoginContents(wc, part, loginWin)
    // Visa vilken webbplats som visas när det inte är minPension, så att det syns var man loggar in.
    loginWin.on('page-title-updated', (ev) => ev.preventDefault())
    wc.on('did-navigate', (_ev, url) => {
      if (loginWin.isDestroyed()) return
      loginWin.setTitle(isMinPension(url) ? 'minPension – logga in' : `minPension – logga in via ${hostOf(url)}`)
    })
    wc.on('did-navigate', (_ev, url) => send(owner, 'navigated', url))
    wc.on('did-navigate-in-page', (_ev, url) => send(owner, 'navigated', url))
    // Automatisk avläsning: så fort pensionsbelopp syns efter inloggningen skickas resultatet till appen.
    let busy = false
    let sentKey = ''
    let prevKey = ''
    const tryRead = async () => {
      if (busy || !win || win.isDestroyed()) return
      busy = true
      try {
        const page = await readPage()
        const r = buildResult(page, captured)
        const key = r.pensions.map((x) => `${x.name}:${x.value}`).join('|')
        // Översikten känns igen direkt; andra sidor när samma resultat setts två gånger i rad (sidan klar).
        const stable = key === prevKey
        prevKey = key
        if (r.pensions.length && key !== sentKey && (r.overview || stable)) {
          sentKey = key
          lastPage = page
          send(owner, 'found', r)
          // Klart: stäng fönstret, vilket också raderar inloggningssessionen.
          if (poll) clearInterval(poll)
          poll = null
          setTimeout(close, 150)
        }
      } catch {
        /* sidan byts just nu */
      } finally {
        busy = false
      }
    }
    // Läs så fort en sida har laddat klart, och därefter tätt medan sidan ritar upp sina värden.
    wc.on('did-finish-load', () => void tryRead())
    wc.on('did-navigate-in-page', () => void tryRead())
    poll = setInterval(() => void tryRead(), 600)
    win.on('closed', () => {
      if (poll) clearInterval(poll)
      poll = null
      win = null
      captured = []
      part.clearStorageData().catch(() => undefined)
      part.clearCache().catch(() => undefined)
      send(owner, 'closed')
    })
    // Inloggningssidan laddas i bakgrunden; fel visas i själva fönstret.
    win.loadURL(START_URL).catch(() => undefined)
    wc.once('did-start-loading', () => captureJson(wc))
  }, guards)

  handle('minpension:read', [], async (): Promise<ReadResult | { error: string }> => {
    if (!win || win.isDestroyed()) return { error: 'minPension-fönstret är stängt. Öppna det igen och logga in.' }
    // Låt sidan bli klar (SPA:er laddar värden efter navigering).
    await new Promise((r) => setTimeout(r, 600))
    lastPage = await readPage()
    return buildResult(lastPage, captured)
  }, guards)

  handle('minpension:close', [], () => close())

  /** Sparar det som lästes, så att tolkningen kan anpassas om minPension ändrar sin sida. Innehåller personuppgifter. */
  handle('minpension:debug', [], async () => {
    await reauth(activeProfile()!, 'spara felsökningsfil med pensionsuppgifter')
    const page = lastPage ?? (await readPage())
    const r = await dialog.showSaveDialog(getMain()!, {
      title: 'Spara felsökningsfil (innehåller dina pensionsuppgifter)',
      defaultPath: `minpension-avlasning-${new Date().toISOString().slice(0, 10)}.json`
    })
    if (r.canceled || !r.filePath) return null
    writeFileSync(r.filePath, JSON.stringify({ savedAt: new Date().toISOString(), page, json: captured, result: buildResult(page, captured) }, null, 2), { encoding: 'utf8', mode: 0o600 })
    secLog('export.saved', { kind: 'minpension-debug' })
    return r.filePath
  }, guards)
}
