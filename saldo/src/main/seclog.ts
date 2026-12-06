import { appendFileSync, chmodSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Säkerhetslogg: en JSON-rad per händelse i <userData>/logs/security.log (0600, katalogen 0700).
 * Loggar aldrig belopp, transaktioner, namn, nycklar, tokens eller filinnehåll – bara händelsens typ
 * och korta, rensade detaljer (kanal, orsak, värdnamn). Roteras vid 512 kB; en äldre fil sparas.
 */

const MAX = 512 * 1024
let dir: string | null = null

export function initSecLog(userData: string) {
  dir = join(userData, 'logs')
}

const SECRETISH = /(sk-ant-[A-Za-z0-9_-]+|-----BEGIN[^-]+-----|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|Bearer\s+\S+)/g

/** Rensar ett värde för loggen: korta strängar, inga nyckel-/tokenliknande mönster. */
export function sanitize(v: unknown): unknown {
  if (v == null || typeof v === 'boolean' || typeof v === 'number') return v
  if (typeof v === 'string') return v.replace(SECRETISH, '[redacted]').replace(/[\r\n\t]/g, ' ').slice(0, 160)
  if (Array.isArray(v)) return v.slice(0, 10).map(sanitize)
  if (typeof v === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, x] of Object.entries(v as Record<string, unknown>).slice(0, 12)) out[k.slice(0, 40)] = /key|token|secret|password|pem|data|json|content|message/i.test(k) ? '[omitted]' : sanitize(x)
    return out
  }
  return String(typeof v)
}

export function secLog(event: string, detail: Record<string, unknown> = {}) {
  const line = JSON.stringify({ ts: new Date().toISOString(), event, ...(sanitize(detail) as object) }) + '\n'
  if (!dir) return
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const f = join(dir, 'security.log')
    if (existsSync(f) && statSync(f).size > MAX) renameSync(f, `${f}.1`)
    appendFileSync(f, line, { mode: 0o600 })
    chmodSync(f, 0o600)
  } catch {
    /* loggningen får aldrig stoppa appen */
  }
}
