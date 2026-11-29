import { accountKey, accountName, accountNumber, consentDays, mapTransaction, pickBalance, type EbBank } from '../../../shared/enablebanking'
import { autoCategorize } from './categorize'
import { addDays, isoDate } from './format'
import { isDuplicate } from './importer'
import type { Account, AppData, Transaction } from './types'
import { uid } from './utils'

/** Bankkoppling via Enable Banking. Kör bara i Mac-appen (window.saldo). */

export const BANK_STYLE: Record<string, [string, string]> = {
  Handelsbanken: ['HB', '#1F4E8C'],
  SEB: ['SEB', '#3E7A3A'],
  Swedbank: ['SW', '#C8601D'],
  Nordea: ['N', '#1B3F8F'],
  'Danske Bank': ['DB', '#123A63'],
  Länsförsäkringar: ['LF', '#1C5DA8'],
  'ICA Banken': ['ICA', '#C4151C'],
  Skandiabanken: ['SK', '#2F6E6A'],
  Avanza: ['AV', '#0D6E3F']
}

export const ebReady = (d: AppData) => !!window.saldo && !!d.settings.key?.appId && !!d.settings.key?.redirectUrl

type Get = () => AppData
type Update = (fn: (d: AppData) => void, label?: string) => void

export interface SyncSummary {
  accounts: number
  added: number
  errors: string[]
}

/** Hämtar saldo och nya transaktioner för ett kopplat konto. */
async function syncAccount(get: Get, update: Update, accId: string, first: boolean): Promise<{ added: number; error?: string }> {
  const d = get()
  const acc = d.accounts.find((a) => a.id === accId)
  const appId = d.settings.key?.appId
  if (!acc?.eb || !appId || !window.saldo) return { added: 0 }
  const mine = d.transactions.filter((t) => t.accountId === acc.id)
  const last = mine.reduce((m, t) => (t.date > m ? t.date : m), '')
  // Första gången: så långt tillbaka banken tillåter. Sedan: från senaste transaktionen minus en vecka.
  const dateFrom = first || !last ? addDays(isoDate(new Date()), -730) : addDays(last, -7)
  const [tx, bal] = await Promise.all([window.saldo.eb.transactions(appId, acc.eb.uid, dateFrom, first || !last), window.saldo.eb.balances(appId, acc.eb.uid)])
  if (!tx.ok) {
    const msg = tx.status === 401 || tx.status === 403 || /expired|consent|session/i.test(tx.error) ? 'Bankkopplingen har gått ut – förnya med BankID.' : tx.error
    update((x) => void (x.accounts.find((a) => a.id === accId)!.syncError = msg))
    return { added: 0, error: `${acc.name}: ${msg}` }
  }
  let added = 0
  update((x) => {
    const a = x.accounts.find((y) => y.id === accId)!
    const known = new Set([...x.transactions.filter((t) => t.accountId === accId && t.extId).map((t) => t.extId), ...(x.removedExt ?? [])])
    const existing = x.transactions.filter((t) => t.accountId === accId)
    for (const raw of tx.data) {
      const m = mapTransaction(raw)
      if (!m || m.pending || known.has(m.extId)) continue
      // Transaktioner som kom in via fil tidigare känns igen på datum, belopp och text.
      if (isDuplicate({ date: m.date, amount: m.amount, description: m.description }, accId, existing.filter((t) => !t.extId))) continue
      const base = { id: uid('t'), date: m.date, description: m.description, raw: m.raw, accountId: accId, amount: m.amount }
      const c = autoCategorize(base, x)
      x.transactions.push({ ...base, extId: m.extId, categoryId: c.categoryId, source: c.source, ruleId: c.ruleId, aiConfidence: c.aiConfidence, suggestions: c.suggestions } as Transaction)
      known.add(m.extId)
      added++
    }
    // Saldot från banken styr: ingående saldo räknas fram så att summan stämmer.
    const b = bal.ok ? pickBalance(bal.data) : null
    if (b !== null) a.openingBalance = Math.round((b - x.transactions.filter((t) => t.accountId === accId).reduce((s, t) => s + t.amount, 0)) * 100) / 100
    a.updatedAt = `${isoDate(new Date())}T${new Date().toTimeString().slice(0, 5)}`
    a.syncError = undefined
  })
  return { added }
}

/** Synkar alla konton som är kopplade via Enable Banking. */
export async function syncAll(get: Get, update: Update, onProgress?: (msg: string) => void): Promise<SyncSummary> {
  const today = isoDate(new Date())
  const accs = get().accounts.filter((a) => a.eb && (!a.consentUntil || a.consentUntil >= today))
  const out: SyncSummary = { accounts: accs.length, added: 0, errors: [] }
  for (let i = 0; i < accs.length; i++) {
    onProgress?.(`Synkar ${accs[i].bank}… ${i + 1} av ${accs.length} konton`)
    const r = await syncAccount(get, update, accs[i].id, false)
    out.added += r.added
    if (r.error) out.errors.push(r.error)
  }
  return out
}

/**
 * Kopplar en bank: inloggning med BankID i bankens fönster, sedan hämtas konton, saldon och historik.
 * Vid förnyelse känns befintliga konton igen och får den nya sessionen.
 */
export async function connectBank(get: Get, update: Update, bank: EbBank, onProgress?: (msg: string) => void): Promise<{ ok: true; summary: SyncSummary; renewed: number } | { ok: false; error: string; cancelled?: boolean }> {
  const d = get()
  const key = d.settings.key
  if (!window.saldo || !key?.appId || !key.redirectUrl) return { ok: false, error: 'Enable Banking är inte konfigurerat. Importera nyckeln och testa anslutningen under Inställningar.' }
  onProgress?.('Logga in med BankID i fönstret som öppnades…')
  const s = await window.saldo.eb.connect({ appId: key.appId, bank: bank.name, country: bank.country, psuType: 'personal', redirectUrl: key.redirectUrl, validDays: consentDays(bank) })
  if (!s.ok) return { ok: false, error: s.error, cancelled: s.code === 'CANCELLED' }
  const session = s.data
  const until = session.access.valid_until.slice(0, 10)
  const [abbr, bg] = BANK_STYLE[bank.name] ?? [bank.name.slice(0, 2).toUpperCase(), '#7A8691']
  const fresh: string[] = []
  let renewed = 0
  update((x) => {
    for (const a of session.accounts) {
      if (!a.uid) continue
      const k = accountKey(a)
      const ex = x.accounts.find((y) => y.eb && (y.eb.key === k || (y.eb.aspsp === session.aspsp.name && y.meta.startsWith(accountNumber(a)))))
      const eb = { sessionId: session.session_id, uid: a.uid, aspsp: session.aspsp.name, country: session.aspsp.country, key: k }
      if (ex) {
        ex.eb = eb
        ex.consentUntil = until
        ex.syncError = undefined
        renewed++
      } else {
        const id = uid('a')
        const acc: Account = { id, name: accountName(a, bank.name), bank: bank.name, logo: abbr, logoBg: bg, kind: 'bank', meta: [accountNumber(a), a.currency && a.currency !== 'SEK' ? a.currency : ''].filter(Boolean).join(' · '), openingBalance: 0, updatedAt: '', consentUntil: until, eb }
        x.accounts.push(acc)
        fresh.push(id)
      }
    }
  }, renewed ? undefined : `koppling av ${bank.name}`)
  const summary: SyncSummary = { accounts: session.accounts.length, added: 0, errors: [] }
  const ids = get().accounts.filter((a) => a.eb?.sessionId === session.session_id).map((a) => a.id)
  for (let i = 0; i < ids.length; i++) {
    onProgress?.(`Hämtar historik… konto ${i + 1} av ${ids.length}`)
    const r = await syncAccount(get, update, ids[i], fresh.includes(ids[i]))
    summary.added += r.added
    if (r.error) summary.errors.push(r.error)
  }
  return { ok: true, summary, renewed }
}
