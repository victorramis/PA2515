import { BrowserWindow, ipcMain, session, shell } from 'electron'
import { randomUUID } from 'node:crypto'
import { makeJwt } from './jwt'
import type { EbApplication, EbBalance, EbBank, EbConnectRequest, EbResult, EbSession, EbTransaction } from '../shared/enablebanking'

/**
 * Enable Banking i main-processen. Nyckeln läses och används bara här; gränssnittet får aldrig se den.
 * JWT enligt https://enablebanking.com/docs/api/reference/#jwt-format-and-signature
 */

// SALDO_EB_API används bara för test mot en lokal låtsasserver.
const API = process.env.SALDO_EB_API || 'https://api.enablebanking.com'

async function call<T>(loadKey: () => string | null, appId: string, method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<EbResult<T>> {
  const pem = loadKey()
  if (!pem) return { ok: false, error: 'Ingen Enable Banking-nyckel är importerad. Importera .pem-filen under Inställningar.' }
  if (!/^[0-9a-f-]{36}$/i.test(appId)) return { ok: false, error: 'Applikations-id saknas eller är ogiltigt. Ange det under Inställningar.' }
  let jwt: string
  try {
    jwt = makeJwt(appId, pem)
  } catch {
    return { ok: false, error: 'Nyckeln kunde inte användas för att signera. Kontrollera att det är rätt .pem-fil.' }
  }
  try {
    const res = await fetch(API + path, {
      method,
      headers: { Authorization: `Bearer ${jwt}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined
    })
    const text = await res.text()
    const json = text ? JSON.parse(text) : {}
    if (!res.ok) {
      const msg = [json.message, json.detail].filter(Boolean).join(' – ') || `HTTP ${res.status}`
      return { ok: false, error: msg, status: res.status, code: json.error }
    }
    return { ok: true, data: json as T }
  } catch (e) {
    return { ok: false, error: `Kunde inte nå Enable Banking: ${(e as Error).message}` }
  }
}

let authWin: BrowserWindow | null = null

export function registerEnableBanking(getMain: () => BrowserWindow | null, loadKey: () => string | null) {
  const api = <T>(appId: string, method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown) => call<T>(loadKey, appId, method, path, body)

  ipcMain.handle('eb:application', (_e, appId: string) => api<EbApplication>(appId, 'GET', '/application'))

  ipcMain.handle('eb:banks', async (_e, appId: string, country: string) => {
    const r = await api<{ aspsps: EbBank[] }>(appId, 'GET', `/aspsps?country=${encodeURIComponent(country)}&psu_type=personal`)
    return r.ok ? { ok: true, data: r.data.aspsps } : r
  })

  /** Startar inloggningen hos banken i ett eget fönster och väntar på omdirigeringen med koden. */
  ipcMain.handle('eb:connect', async (_e, req: EbConnectRequest): Promise<EbResult<EbSession>> => {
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

    const code = await new Promise<EbResult<string>>((resolve) => {
      const part = session.fromPartition(`eb-${Date.now()}`, { cache: false })
      authWin = new BrowserWindow({
        width: 980,
        height: 820,
        parent: getMain() ?? undefined,
        title: `${req.bank} – logga in`,
        webPreferences: { session: part, contextIsolation: true, nodeIntegration: false, sandbox: true }
      })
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
        if (!url.startsWith(req.redirectUrl)) return false
        const u = new URL(url)
        if (u.searchParams.get('state') !== state) finish({ ok: false, error: 'Svaret från banken hörde inte till den här inloggningen. Försök igen.' })
        else if (u.searchParams.get('code')) finish({ ok: true, data: u.searchParams.get('code')! })
        else finish({ ok: false, error: u.searchParams.get('error_description') || u.searchParams.get('error') || 'Inloggningen avbröts hos banken.' })
        return true
      }
      part.webRequest.onBeforeRequest((d, cb) => cb({ cancel: check(d.url) }))
      const wc = authWin.webContents
      wc.on('will-redirect', (ev, url) => check(url) && ev.preventDefault())
      wc.on('will-navigate', (ev, url) => {
        if (/^bankid:/i.test(url)) {
          ev.preventDefault()
          shell.openExternal(url)
        } else if (check(url)) ev.preventDefault()
      })
      wc.setWindowOpenHandler(({ url }) => {
        if (/^bankid:/i.test(url)) shell.openExternal(url)
        else if (!check(url)) wc.loadURL(url)
        return { action: 'deny' }
      })
      authWin.on('closed', () => {
        authWin = null
        part.clearStorageData().catch(() => undefined)
        finish({ ok: false, error: 'Inloggningsfönstret stängdes innan banken var klar.', code: 'CANCELLED' })
      })
      authWin.loadURL(start.data.url).catch(() => undefined)
    })
    if (!code.ok) return code
    return api<EbSession>(req.appId, 'POST', '/sessions', { code: code.data })
  })

  ipcMain.handle('eb:balances', async (_e, appId: string, uid: string) => {
    const r = await api<{ balances: EbBalance[] }>(appId, 'GET', `/accounts/${encodeURIComponent(uid)}/balances`)
    return r.ok ? { ok: true, data: r.data.balances } : r
  })

  /** Alla transaktioner från ett datum, sida för sida. */
  ipcMain.handle('eb:transactions', async (_e, appId: string, uid: string, dateFrom: string, longest: boolean): Promise<EbResult<EbTransaction[]>> => {
    const out: EbTransaction[] = []
    let key: string | undefined
    for (let page = 0; page < 200; page++) {
      const q = new URLSearchParams({ date_from: dateFrom })
      if (longest) q.set('strategy', 'longest')
      if (key) q.set('continuation_key', key)
      const r = await api<{ transactions: EbTransaction[]; continuation_key?: string | null }>(appId, 'GET', `/accounts/${encodeURIComponent(uid)}/transactions?${q}`)
      if (!r.ok) return out.length ? { ok: true, data: out } : r
      out.push(...r.data.transactions)
      key = r.data.continuation_key ?? undefined
      if (!key) break
    }
    return { ok: true, data: out }
  })

  ipcMain.handle('eb:delete-session', (_e, appId: string, sessionId: string) => api(appId, 'DELETE', `/sessions/${encodeURIComponent(sessionId)}`))
}
