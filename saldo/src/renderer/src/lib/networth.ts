import { accountBalance, balanceAt } from './analytics'
import { addDays, shiftMonth } from './format'
import { loanBalanceAt, valueAt } from './loans'
import { hasHolding, isHoldingAsset } from './pension-map'
import type { AppData } from './types'

/**
 * Nettoförmögenhet: tillgångar minus skulder.
 *
 * Tillgångar: kontonas saldon (kreditkort med skuld blir negativa), privata tillgångar (ISK, eget
 * företag om det är påslaget), bostaden och, om man vill, pensionerna. Skulder: lånen.
 * Historiken räknas fram: konton ur transaktionerna, pension ur avläsningarna från minPension,
 * övrigt ur sparade värden. Före första kända värdet används det första kända värdet.
 */

export interface NetWorthPoint {
  key: string // månad, ”2026-11”
  date: string // sista dagen (eller i dag)
  cash: number
  investments: number
  property: number
  pension: number
  debt: number
  assets: number
  net: number
}

export interface NetWorthOpts {
  pension: boolean
}

export function pensionAt(d: AppData, iso: string): number {
  const snaps = [...d.snapshots].sort((a, b) => (a.fetchedAt < b.fetchedAt ? -1 : 1))
  if (!snaps.length) return 0
  const s = [...snaps].reverse().find((x) => x.fetchedAt.slice(0, 10) <= iso) ?? snaps[0]
  return Object.values(s.values).reduce((sum, v) => sum + v.value, 0)
}

export function netWorthAt(d: AppData, iso: string, o: NetWorthOpts, today: string): Omit<NetWorthPoint, 'key'> {
  const cash = iso >= today ? d.accounts.reduce((s, a) => s + accountBalance(a, d.transactions), 0) : balanceAt(d, iso)
  const holding = hasHolding(d)
  const investments = d.privateAssets.filter((a) => holding || !isHoldingAsset(a.id)).reduce((s, a) => s + valueAt(a.history ?? [], iso, a.value), 0)
  const property = d.property ? valueAt(d.property.history, iso, d.property.value) : 0
  const pension = o.pension ? pensionAt(d, iso) : 0
  const debt = (d.loans ?? []).reduce((s, l) => s + loanBalanceAt(l, iso), 0)
  const assets = cash + investments + property + pension
  return { date: iso, cash, investments, property, pension, debt, assets, net: assets - debt }
}

/** Värdet i slutet av varje månad, de senaste n månaderna (den här månaden: i dag). */
export function netWorthSeries(d: AppData, today: string, n: number, o: NetWorthOpts): NetWorthPoint[] {
  const cur = today.slice(0, 7)
  return Array.from({ length: n }, (_, i) => {
    const key = shiftMonth(cur, i - n + 1)
    const date = key === cur ? today : addDays(`${shiftMonth(key, 1)}-01`, -1)
    return { key, ...netWorthAt(d, date, o, today) }
  })
}
