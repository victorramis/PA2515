import { app, BrowserWindow, session } from 'electron'
import { randomUUID } from 'node:crypto'
import { CHILD_WINDOW_OPTIONS, detachOnClose } from './child-window'
import { makeJwt } from './jwt'
import { secLog } from './seclog'
import { handle, openExternalSafe } from './security'
import { ISO_DATE, UUID, v } from './validate'
import type { EbApplication, EbBalance, EbBank, EbConnectRequest, EbResult, EbSession, EbTransaction } from '../shared/enablebanking'

/**
 * Enable Banking i main-processen. Nyckeln läses och används bara här; gränssnittet får aldrig se den.
 * JWT enligt https://enablebanking.com/docs/api/reference/#jwt-format-and-signature
 *
 * - Bara https mot api.enablebanking.com (adressen kan bara pekas om i utvecklingsläge).
 * - Tidsgräns och storleksgräns på varje svar.
 * - Inloggningsfönstret hos banken har egen tillfällig session, sandlåda och inga behörigheter.
 */

const DEFAULT_API = 'https://api.enablebanking.com'
const API = (!app.isPackaged && process.env.SALDO_EB_API) || DEFAULT_API
const TIMEOUT_MS = 30_000
const MAX_RESPONSE = 20 * 1024 * 1024

/** Läser svaret med storleksgräns. */
async function readLimited(res: Response): Promise<string> {
  const len = Number(res.headers.get('content-length') ?? 0)
  if (len > MAX_RESPONSE) throw new Error('Svaret är för stort.')
  if (!res.body) return ''
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MAX_RESPONSE) {
      await reader.cancel()
      throw new Error('Svaret är för stort.')
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString('utf8')
}

async function call<T>(loadKey: () => string | null, appId: string, method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<EbResult<T>> {
  const pem = loadKey()
  if (!pem) return { ok: false, error: 'Ingen Enable Banking-nyckel är importerad. Importera .pem-filen under Inställningar.' }
  if (!UUID.test(appId)) return { ok: false, error: 'Applikations-id saknas eller är ogiltigt. Ange det under Inställningar.' }
  let jwt: string
  try {
    jwt = makeJwt(appId, pem)
  } catch {
    return { ok: false, error: 'Nyckeln kunde inte användas för att signera. Kontrollera att det är rätt .pem-fil.' }
  }
  try {
    const res = await fetch(API + path, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Authorization: `Bearer ${jwt}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined
    })
    const text = await readLimited(res)
    let json: Record<string, unknown> = {}
    try {
      json = text ? JSON.parse(text) : {}
    } catch {
      if (res.ok) return { ok: false, error: 'Enable Banking svarade med något som inte gick att tolka.' }
    }
    if (!res.ok) {
      const msg = [json.message, json.detail].filter((x) => typeof x === 'string').join(' – ').slice(0, 300) || `HTTP ${res.status}`
      if (res.status === 401 || res.status === 403) secLog('eb.auth-failed', { status: res.status })
      return { ok: false, error: msg, status: res.status, code: typeof json.error === 'string' ? json.error : undefined }
    }
    return { ok: true, data: json as T }
  } catch (e) {
    const name = (e as Error).name
    return { ok: false, error: name === 'TimeoutError' ? 'Enable Banking svarade inte i tid.' : 'Kunde inte nå Enable Banking. Kontrollera internetanslutningen.' }
  }
}

/** Adressen banken skickar tillbaka till: https (eller http på den egna datorn för test). */
export function validRedirect(url: string): boolean {
  try {
    const u = new URL(url)
    if (u.username || u.password || u.hash) return false
    if (u.protocol === 'https:') return true
    return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')
  } catch {
    return false
  }
}

/** Är url omdirigeringen (samma ursprung och sökväg, inte bara samma början)? */
export function matchesRedirect(url: string, redirect: string): boolean {
  try {
    const a = new URL(url)
    const b = new URL(redirect)
    return a.origin === b.origin && a.pathname.replace(/\/+$/, '') === b.pathname.replace(/\/+$/, '')
  } catch {
    return false
  }
}

let authWin: BrowserWindow | null = null

const appId = v.string({ max: 36, pattern: UUID })
const opaque = v.string({ min: 1, max: 200, pattern: /^[A-Za-z0-9._~:@-]+$/ })

export function registerEnableBanking(getMain: () => BrowserWindow | null, loadKey: () => string | null, guards: (() => void)[]) {
  const api = <T>(id: string, method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown) => call<T>(loadKey, id, method, path, body)

  handle('eb:application', [appId], (_e, id: string) => api<EbApplication>(id, 'GET', '/application'), guards)

  handle('eb:banks', [appId, v.string({ max: 2, pattern: /^[A-Z]{2}$/ })], async (_e, id: string, country: string) => {
    const r = await api<{ aspsps: EbBank[] }>(id, 'GET', `/aspsps?country=${encodeURIComponent(country)}&psu_type=personal`)
    return r.ok ? { ok: true, data: Array.isArray(r.data.aspsps) ? r.data.aspsps : [] } : r
  }, guards)

  const connectReq = v.object({
    appId,
    bank: v.string({ min: 1, max: 200 }),
    country: v.string({ max: 2, pattern: /^[A-Z]{2}$/ }),
    psuType: v.literal('personal', 'business'),
    redirectUrl: v.string({ min: 8, max: 500 }),
    validDays: v.number({ min: 1, max: 730, int: true })
  })

  /** Startar inloggningen hos banken i ett eget fönster och väntar på omdirigeringen med koden. */
  handle('eb:connect', [connectReq], async (_e, req: EbConnectRequest): Promise<EbResult<EbSession>> => {
    if (!validRedirect(req.redirectUrl)) return { ok: false, error: 'Omdirigeringsadressen måste vara https.' }
    if (authWin && !authWin.isDestroyed()) authWin.close()
    const state = randomUUID()
    const validUntil = new Date(Date.now() + req.validDays * 86400000).toISOString()
    const start = await api<{ url: string }>(req.appId, 'POST', '/auth', {
      access: { valid_until: validUntil },
      aspsp: { name: req.bank, country: req.country },
      state,
      redirect_url: req.redirectUrl,
      psu_type: req.psuType,
      language: 'sv'
    })
    if (!start.ok) return start
    if (typeof start.data.url !== 'string' || !start.data.url.startsWith('https://')) return { ok: false, error: 'Enable Banking gav ingen giltig inloggningsadress.' }

    const code = await new Promise<EbResult<string>>((resolve) => {
      const part = session.fromPartition(`eb-${randomUUID()}`, { cache: false })
      authWin = new BrowserWindow({
        width: 980,
        height: 820,
        parent: getMain() ?? undefined,
        ...CHILD_WINDOW_OPTIONS,
        title: `${req.bank} – logga in`,
        webPreferences: { session: part, contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, allowRunningInsecureContent: false, webviewTag: false, devTools: !app.isPackaged, spellcheck: false }
      })
      detachOnClose(authWin, getMain)
      let done = false
      const finish = (r: EbResult<string>) => {
        if (done) return
        done = true
        resolve(r)
        setTimeout(() => {
          if (authWin && !authWin.isDestroyed()) authWin.close()
        }, 50)
      }
      // Omdirigeringen till redirect_url fångas innan den laddas, så adressen behöver inte finnas på riktigt.
      const check = (url: string) => {
        if (!matchesRedirect(url, req.redirectUrl)) return false
        const u = new URL(url)
        if (u.searchParams.get('state') !== state) {
          secLog('eb.state-mismatch', {})
          finish({ ok: false, error: 'Svaret från banken hörde inte till den här inloggningen. Försök igen.' })
        } else if (u.searchParams.get('code')) finish({ ok: true, data: u.searchParams.get('code')!.slice(0, 2000) })
        else finish({ ok: false, error: (u.searchParams.get('error_description') || u.searchParams.get('error') || 'Inloggningen avbröts hos banken.').slice(0, 300) })
        return true
      }
      part.webRequest.onBeforeRequest((d, cb) => cb({ cancel: check(d.url) }))
      const wc = authWin.webContents
      // Bankernas inloggning får gå över https; allt annat stoppas.
      const allowedNav = (url: string) => url.startsWith('https://')
      wc.on('will-redirect', (ev, url) => {
        if (check(url)) ev.preventDefault()
        else if (!allowedNav(url)) {
          ev.preventDefault()
          secLog('nav.blocked', { window: 'bank' })
        }
      })
      wc.on('will-navigate', (ev, url) => {
        if (/^bankid:/i.test(url)) {
          ev.preventDefault()
          openExternalSafe(url, { bankId: true })
        } else if (check(url)) ev.preventDefault()
        else if (!allowedNav(url)) {
          ev.preventDefault()
          secLog('nav.blocked', { window: 'bank' })
        }
      })
      wc.setWindowOpenHandler(({ url }) => {
        if (/^bankid:/i.test(url)) openExternalSafe(url, { bankId: true })
        else if (!check(url) && allowedNav(url)) wc.loadURL(url)
        return { action: 'deny' }
      })
      wc.on('will-attach-webview', (ev) => ev.preventDefault())
      authWin.on('closed', () => {
        authWin = null
        part.clearStorageData().catch(() => undefined)
        part.clearCache().catch(() => undefined)
        finish({ ok: false, error: 'Inloggningsfönstret stängdes innan banken var klar.', code: 'CANCELLED' })
      })
      authWin.loadURL(start.data.url).catch(() => undefined)
    })
    if (!code.ok) return code
    return api<EbSession>(req.appId, 'POST', '/sessions', { code: code.data })
  }, guards)

  handle('eb:balances', [appId, opaque], async (_e, id: string, uid: string) => {
    const r = await api<{ balances: EbBalance[] }>(id, 'GET', `/accounts/${encodeURIComponent(uid)}/balances`)
    return r.ok ? { ok: true, data: Array.isArray(r.data.balances) ? r.data.balances : [] } : r
  }, guards)

  /** Alla transaktioner från ett datum, sida för sida. */
  handle(
    'eb:transactions',
    [appId, opaque, v.string({ max: 10, pattern: ISO_DATE }), v.bool()],
    async (_e, id: string, uid: string, dateFrom: string, longest: boolean): Promise<EbResult<EbTransaction[]>> => {
      const out: EbTransaction[] = []
      let key: string | undefined
      for (let page = 0; page < 200; page++) {
        const q = new URLSearchParams({ date_from: dateFrom })
        if (longest) q.set('strategy', 'longest')
        if (key) q.set('continuation_key', key)
        const r = await api<{ transactions: EbTransaction[]; continuation_key?: string | null }>(id, 'GET', `/accounts/${encodeURIComponent(uid)}/transactions?${q}`)
        if (!r.ok) return out.length ? { ok: true, data: out } : r
        if (Array.isArray(r.data.transactions)) out.push(...r.data.transactions)
        if (out.length > 200_000) break
        key = typeof r.data.continuation_key === 'string' ? r.data.continuation_key : undefined
        if (!key) break
      }
      return { ok: true, data: out }
    },
    guards
  )

  handle('eb:delete-session', [appId, opaque], (_e, id: string, sessionId: string) => api(id, 'DELETE', `/sessions/${encodeURIComponent(sessionId)}`), guards)
}
