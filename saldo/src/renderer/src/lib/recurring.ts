import { isExpense, isIncome, merchantName, ownTransfers, type CatIndex } from './analytics'
import { normalizeMerchant } from './categorize'
import { addDays, daysBetween } from './format'
import type { AppData, Transaction } from './types'

/**
 * Återkommande betalningar och inkomster (prenumerationer, räkningar, lön), hittade automatiskt.
 *
 * Transaktioner grupperas per handlare. En grupp räknas som återkommande om
 * - den har minst tre förekomster (två för årliga, med nästan samma belopp),
 * - de flesta mellanrummen passar en rytm (vecka, månad, kvartal, halvår eller år), och
 * - beloppet är stabilt (fast) eller varierar inom rimliga gränser (t.ex. el).
 * Överföringar mellan egna konton räknas inte.
 */

export type Cadence = 'vecka' | 'månad' | 'kvartal' | 'halvår' | 'år'

export interface Recurring {
  /** Normaliserad handlare, används för att ignorera. */
  key: string
  name: string
  kind: 'expense' | 'income'
  categoryId: string | null
  accountId: string
  cadence: Cadence
  /** Ungefärligt antal dagar mellan dragningarna. */
  days: number
  /** Senaste beloppet (positivt). */
  amount: number
  /** Snittet av de senaste tre beloppen (positivt). */
  avg: number
  /** Kostnad eller inkomst per år, ungefär. */
  yearly: number
  /** Per månad, ungefär. */
  monthly: number
  variable: boolean
  first: string
  last: string
  /** Nästa förväntade datum. */
  next: string
  count: number
  /** Har dragits enligt rytmen nyligen. */
  active: boolean
  /** Senaste prisändring (bara fasta belopp, senaste året). */
  priceChange?: { from: number; to: number; date: string }
  txIds: string[]
}

const CADENCES: { c: Cadence; days: number; tol: number; perYear: number }[] = [
  { c: 'vecka', days: 7, tol: 2, perYear: 52 },
  { c: 'månad', days: 30.4, tol: 5, perYear: 12 },
  { c: 'kvartal', days: 91, tol: 12, perYear: 4 },
  { c: 'halvår', days: 182, tol: 18, perYear: 2 },
  { c: 'år', days: 365, tol: 25, perYear: 1 }
]

export const recurringKey = (t: Pick<Transaction, 'description'>) => normalizeMerchant(t.description) || t.description.toLowerCase()

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** Lägger till månader och behåller dagen i månaden så långt det går (31 jan → 28 feb). */
export function addMonthsIso(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const first = new Date(y, m - 1 + n, 1)
  const dim = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  return `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, '0')}-${String(Math.min(d, dim)).padStart(2, '0')}`
}

/** Nästa datum efter iso enligt rytmen. */
export function stepDate(iso: string, cadence: Cadence): string {
  switch (cadence) {
    case 'vecka':
      return addDays(iso, 7)
    case 'månad':
      return addMonthsIso(iso, 1)
    case 'kvartal':
      return addMonthsIso(iso, 3)
    case 'halvår':
      return addMonthsIso(iso, 6)
    case 'år':
      return addMonthsIso(iso, 12)
  }
}

export const perYear = (c: Cadence) => CADENCES.find((x) => x.c === c)!.perYear

export function detectRecurring(d: Pick<AppData, 'transactions' | 'recurringIgnore'>, ci: CatIndex, today: string): Recurring[] {
  const ignore = new Set(d.recurringIgnore ?? [])
  const groups = new Map<string, Transaction[]>()
  for (const t of d.transactions) {
    if (t.date > today || t.amount === 0 || ownTransfers(t, ci)) continue
    const kind = t.amount < 0 && isExpense(t, ci) ? 'expense' : t.amount > 0 && isIncome(t, ci) ? 'income' : null
    if (!kind) continue
    const key = `${kind}|${recurringKey(t)}|${t.accountId}`
    const g = groups.get(key)
    if (g) g.push(t)
    else groups.set(key, [t])
  }

  const out: Recurring[] = []
  for (const [gk, all] of groups) {
    const [kind, key] = gk.split('|') as ['expense' | 'income', string, string]
    if (ignore.has(key) || all.length < 2) continue
    // Flera dragningar samma dag räknas som en.
    const byDay = new Map<string, Transaction>()
    for (const t of all.sort((a, b) => (a.date < b.date ? -1 : 1))) {
      const prev = byDay.get(t.date)
      if (!prev || Math.abs(t.amount) > Math.abs(prev.amount)) byDay.set(t.date, t)
    }
    const txs = [...byDay.values()].slice(-13)
    if (txs.length < 2) continue
    const gaps = txs.slice(1).map((t, i) => daysBetween(txs[i].date, t.date))
    const g = median(gaps)
    const cad = CADENCES.find((x) => Math.abs(g - x.days) <= x.tol)
    if (!cad) continue
    const fit = gaps.filter((x) => Math.abs(x - cad.days) <= cad.tol * 1.6).length / gaps.length
    if (fit < 0.75) continue
    const amounts = txs.map((t) => Math.abs(t.amount))
    const med = median(amounts)
    const recent = amounts.slice(-3)
    const spread = (Math.max(...recent) - Math.min(...recent)) / med
    const fixed = spread <= 0.12
    const variable = !fixed && amounts.every((a) => a >= med * 0.4 && a <= med * 2.5)
    if (!fixed && !variable) continue
    if (txs.length < 3 && !(cad.c === 'år' && fixed)) continue
    // Veckovisa ”prenumerationer” med varierande belopp är oftast vanliga inköp.
    if (cad.c === 'vecka' && !fixed) continue

    const last = txs[txs.length - 1]
    let next = stepDate(last.date, cad.c)
    const active = daysBetween(last.date, today) <= cad.days * 1.5 + 5
    // Försenad men fortfarande aktiv: nästa är i dag.
    if (active && next < today) next = today
    const avg = recent.slice(-3).reduce((s, x) => s + x, 0) / Math.min(3, recent.length)
    let priceChange: Recurring['priceChange']
    if (fixed || txs.length >= 4) {
      // Leta efter den senaste ändringen bland de senaste förekomsterna (bara fasta nivåer).
      for (let i = txs.length - 1; i > 0; i--) {
        const a = Math.abs(txs[i - 1].amount)
        const b = Math.abs(txs[i].amount)
        if (Math.abs(b - a) / a > 0.02 && Math.abs(b - a) >= 5) {
          const stableAfter = txs.slice(i).every((t) => Math.abs(Math.abs(t.amount) - b) / b <= 0.02)
          const stableBefore = txs.slice(Math.max(0, i - 3), i).every((t) => Math.abs(Math.abs(t.amount) - a) / a <= 0.02)
          if (stableAfter && stableBefore && daysBetween(txs[i].date, today) <= 365) priceChange = { from: a, to: b, date: txs[i].date }
          break
        }
      }
    }
    out.push({
      key,
      name: displayName(last.description),
      kind,
      categoryId: last.categoryId,
      accountId: last.accountId,
      cadence: cad.c,
      days: cad.days,
      amount: Math.abs(last.amount),
      avg,
      yearly: avg * cad.perYear,
      monthly: (avg * cad.perYear) / 12,
      variable: !fixed,
      first: txs[0].date,
      last: last.date,
      next,
      count: txs.length,
      active,
      priceChange,
      txIds: all.map((t) => t.id)
    })
  }
  return out.sort((a, b) => b.yearly - a.yearly)
}

function displayName(desc: string): string {
  const m = merchantName(desc)
  return m.length >= 3 ? m : desc
}

export interface Due {
  r: Recurring
  date: string
}

/** Förväntade dragningar och inkomster från och med from till och med to (aktiva poster). */
export function upcoming(list: Recurring[], from: string, to: string): Due[] {
  const out: Due[] = []
  for (const r of list) {
    if (!r.active) continue
    let dt = r.next
    for (let i = 0; i < 60 && dt <= to; i++) {
      if (dt >= from) out.push({ r, date: dt })
      dt = stepDate(dt, r.cadence)
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.r.amount - a.r.amount))
}
