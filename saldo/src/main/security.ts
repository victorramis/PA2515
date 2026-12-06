import { app, ipcMain, protocol, session, shell, type IpcMainInvokeEvent, type Session, type WebContents } from 'electron'
import { realpathSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, relative, sep } from 'node:path'
import { secLog } from './seclog'
import { checkArgs, InvalidInput, type Check } from './validate'

/**
 * Säkerhetsgränsen mellan main och gränssnittet.
 *
 * - Gränssnittet laddas från app://saldo/ (eget protokoll, se serveApp) i paketerad app.
 * - Alla IPC-anrop går genom handle(): avsändaren måste vara huvudfönstrets toppram med rätt ursprung,
 *   argumenten valideras mot scheman och fel loggas utan innehåll.
 * - Navigering, nya fönster, webview och behörigheter (kamera, plats, notiser …) nekas som standard.
 * - Externa länkar öppnas bara med https: (och bankid: från bankfönstren).
 */

export const APP_SCHEME = 'app'
export const APP_HOST = 'saldo'
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`

/** Ursprung som får använda IPC. I utvecklingsläge även Vites server (bara när appen inte är paketerad). */
export function trustedOrigins(): string[] {
  const list = [APP_ORIGIN]
  const dev = process.env.ELECTRON_RENDERER_URL
  if (dev && !app.isPackaged) {
    try {
      list.push(new URL(dev).origin)
    } catch {
      /* ogiltig adress ignoreras */
    }
  }
  return list
}

export function originOf(url: string): string | null {
  try {
    const u = new URL(url)
    return u.protocol === `${APP_SCHEME}:` ? `${APP_SCHEME}://${u.host}` : u.origin
  } catch {
    return null
  }
}

let mainContents: () => WebContents | null = () => null
export function setMainContents(fn: () => WebContents | null) {
  mainContents = fn
}

/** Kommer anropet från huvudfönstrets toppram med ett betrott ursprung? */
export function isTrustedSender(e: Pick<IpcMainInvokeEvent, 'sender' | 'senderFrame'>, origins = trustedOrigins(), main = mainContents()): boolean {
  const frame = e.senderFrame
  if (!frame || !main || main.isDestroyed() || e.sender.id !== main.id) return false
  // Bara toppramen (inga inbäddade ramar).
  if (frame.parent !== null) return false
  const o = originOf(frame.url)
  return !!o && origins.includes(o)
}

export class Denied extends Error {}

type Guard = (channel: string) => void | Promise<void>

/**
 * Registrerar en IPC-hanterare med avsändarkontroll, argumentvalidering och valfria vakter
 * (t.ex. "appen får inte vara låst"). Fel som når gränssnittet har aldrig med interna detaljer.
 */
export function handle<A extends unknown[], R>(channel: string, checks: Check<unknown>[], fn: (e: IpcMainInvokeEvent, ...args: A) => R | Promise<R>, guards: Guard[] = []) {
  ipcMain.handle(channel, async (e, ...raw) => {
    if (!isTrustedSender(e)) {
      secLog('ipc.rejected-sender', { channel, url: e.senderFrame?.url?.slice(0, 80) ?? null })
      throw new Error('Nekad.')
    }
    let args: unknown[]
    try {
      args = checkArgs(raw, checks)
    } catch (err) {
      secLog('ipc.invalid-input', { channel, reason: err instanceof InvalidInput ? err.message : 'okänt' })
      throw new Error('Ogiltiga uppgifter.')
    }
    for (const g of guards) {
      try {
        await g(channel)
      } catch (err) {
        secLog('ipc.denied', { channel, reason: err instanceof Denied ? err.message : 'vakt' })
        throw new Error(err instanceof Denied ? err.message : 'Nekad.')
      }
    }
    return fn(e, ...(args as A))
  })
}

/** Får adressen öppnas i webbläsaren eller annan app? */
export function externalAllowed(url: string, o: { bankId?: boolean } = {}): boolean {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return false
  }
  if (u.username || u.password) return false
  if (u.protocol === 'https:') return !!u.hostname && url.length <= 2048
  if (o.bankId && u.protocol === 'bankid:') return url.length <= 2048
  return false
}

export function openExternalSafe(url: string, o: { bankId?: boolean } = {}) {
  if (!externalAllowed(url, o)) {
    let scheme = 'ogiltig'
    try {
      scheme = new URL(url).protocol
    } catch {
      /* ogiltig */
    }
    secLog('nav.external-blocked', { scheme })
    return
  }
  void shell.openExternal(url)
}

const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'none'",
  "media-src 'self'",
  "object-src 'none'",
  "frame-src 'none'",
  "child-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'"
].join('; ')
export const CONTENT_SECURITY_POLICY = CSP

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.ogg': 'audio/ogg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.map': 'application/json'
}

/** Måste anropas innan app är redo. */
export function registerAppScheme() {
  protocol.registerSchemesAsPrivileged([{ scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }])
}

/**
 * Löser en sökväg i app://saldo/… till en fil under root. Null om den hamnar utanför (../, kodade
 * snedstreck, symboliska länkar ut ur katalogen) eller om värden är fel.
 */
export function resolveAppPath(root: string, url: string): string | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  if (u.protocol !== `${APP_SCHEME}:` || u.host !== APP_HOST) return null
  let p: string
  try {
    p = decodeURIComponent(u.pathname)
  } catch {
    return null
  }
  if (p.includes('\0') || p.includes('\\')) return null
  if (p === '/' || p === '') p = '/index.html'
  const file = normalize(join(root, p))
  const rel = relative(root, file)
  if (!rel || rel.startsWith('..') || rel.split(sep).includes('..')) return null
  try {
    const real = realpathSync(file)
    const realRoot = realpathSync(root)
    if (real !== realRoot && !real.startsWith(realRoot + sep)) return null
    return real
  } catch {
    return null
  }
}

/** Serverar det byggda gränssnittet på app://saldo/ med CSP och utan åtkomst utanför katalogen. */
export function serveApp(root: string) {
  protocol.handle(APP_SCHEME, async (req) => {
    const file = resolveAppPath(root, req.url)
    if (!file) {
      secLog('protocol.blocked', { path: (() => { try { return new URL(req.url).pathname.slice(0, 80) } catch { return 'ogiltig' } })() })
      return new Response('Not found', { status: 404 })
    }
    const ext = extname(file).toLowerCase()
    if (ext === '.map' && app.isPackaged) return new Response('Not found', { status: 404 })
    try {
      const body = await readFile(file)
      return new Response(body, {
        status: 200,
        headers: {
          'Content-Type': MIME[ext] ?? 'application/octet-stream',
          'Content-Security-Policy': CSP,
          'X-Content-Type-Options': 'nosniff',
          'Cross-Origin-Opener-Policy': 'same-origin',
          'Cross-Origin-Resource-Policy': 'same-origin',
          'Referrer-Policy': 'no-referrer'
        }
      })
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
}

/** Nekar alla behörigheter (kamera, mikrofon, plats, notiser, MIDI, HID, USB, seriell …) i en session. */
export function lockDownSession(s: Session, allowClipboardWrite: (origin: string) => boolean = () => false) {
  s.setPermissionRequestHandler((wc, permission, cb, details) => {
    const origin = originOf(details.requestingUrl ?? wc?.getURL() ?? '') ?? ''
    const ok = permission === 'clipboard-sanitized-write' && allowClipboardWrite(origin)
    if (!ok) secLog('permission.denied', { permission, origin: origin.slice(0, 60) })
    cb(ok)
  })
  s.setPermissionCheckHandler((_wc, permission, requestingOrigin) => permission === 'clipboard-sanitized-write' && allowClipboardWrite(originOf(requestingOrigin) ?? ''))
  s.setDevicePermissionHandler(() => false)
  s.setDisplayMediaRequestHandler((_req, cb) => cb({}))
  s.on('will-download', (e) => {
    e.preventDefault()
    secLog('download.blocked', {})
  })
}

/** Globala regler för alla webbinnehåll som skapas (även fönster som öppnas senare). */
export function hardenAllContents() {
  app.on('session-created', (s) => lockDownSession(s))
  lockDownSession(session.defaultSession, (origin) => trustedOrigins().includes(origin))
  app.on('web-contents-created', (_e, wc) => {
    wc.on('will-attach-webview', (ev) => {
      ev.preventDefault()
      secLog('webview.blocked', {})
    })
    // Standard: inga nya fönster. Fönster som behöver något annat sätter egen hanterare.
    wc.setWindowOpenHandler(({ url }) => {
      openExternalSafe(url)
      return { action: 'deny' }
    })
  })
}

/** Huvudfönstret får bara visa appens egna sidor. Övriga adresser öppnas externt om de är https. */
export function guardMainNavigation(wc: WebContents) {
  const block = (ev: { preventDefault(): void }, url: string) => {
    const o = originOf(url)
    if (o && trustedOrigins().includes(o)) return
    ev.preventDefault()
    secLog('nav.blocked', { origin: o?.slice(0, 60) ?? 'ogiltig' })
    openExternalSafe(url)
  }
  wc.on('will-navigate', block)
  wc.on('will-redirect', block)
  wc.on('will-frame-navigate', (ev) => {
    if (ev.isMainFrame) return
    const o = originOf(ev.url)
    if (o && trustedOrigins().includes(o)) return
    ev.preventDefault()
    secLog('nav.frame-blocked', { origin: o?.slice(0, 60) ?? 'ogiltig' })
  })
  wc.setWindowOpenHandler(({ url }) => {
    openExternalSafe(url)
    return { action: 'deny' }
  })
}
