import { holdsBalance, isExpense, monthFlows, spendByMain, UNCAT, type CatIndex, type MonthFlow } from './analytics'
import { addDays, formatKr, monthKey, monthLabel, shiftMonth } from './format'
import { netWorthAt } from './networth'
import type { Recurring } from './recurring'
import type { AppData, Transaction } from './types'

/**
 * Månadsrapport: summering av en månad jämfört med föregående månad och samma månad i fjol.
 * Texten skrivs utifrån siffrorna (inga externa tjänster).
 */

export interface CatRow {
  id: string
  cur: number
  prev: number
  lastYear: number
}

export interface MonthReport {
  key: string
  prevKey: string
  yearKey: string
  cur: MonthFlow
  prev: MonthFlow
  lastYear: MonthFlow
  rate: number | null
  cats: CatRow[]
  biggest: Transaction[]
  newRec: Recurring[]
  raised: Recurring[]
  recurringMonthly: number
  netWorth: { end: number; change: number } | null
  flows12: MonthFlow[]
  bullets: string[]
}

const pct = (a: number, b: number) => (b ? ((a - b) / b) * 100 : null)
const endOf = (key: string) => addDays(`${shiftMonth(key, 1)}-01`, -1)

export function monthReport(d: AppData, ci: CatIndex, rec: Recurring[], key: string, today: string, catName: (id: string) => string): MonthReport {
  const prevKey = shiftMonth(key, -1)
  const yearKey = shiftMonth(key, -12)
  const [prev, cur] = monthFlows(d.transactions, ci, key, 2)
  const lastYear = monthFlows(d.transactions, ci, yearKey, 1)[0]
  const a = spendByMain(d.transactions, ci, [key])
  const b = spendByMain(d.transactions, ci, [prevKey])
  const y = spendByMain(d.transactions, ci, [yearKey])
  const ids = [...new Set([...a.keys(), ...b.keys(), ...y.keys()])]
  const cats = ids
    .map((id) => ({ id, cur: Math.max(0, a.get(id) ?? 0), prev: Math.max(0, b.get(id) ?? 0), lastYear: Math.max(0, y.get(id) ?? 0) }))
    .filter((r) => r.cur || r.prev || r.lastYear)
    .sort((x, z) => z.cur - x.cur || z.prev - x.prev)
  const biggest = d.transactions
    .filter((t) => monthKey(t.date) === key && t.amount < 0 && isExpense(t, ci))
    .sort((x, z) => x.amount - z.amount)
    .slice(0, 5)
  const exp = rec.filter((r) => r.kind === 'expense')
  const newRec = exp.filter((r) => monthKey(r.first) === key)
  const raised = exp.filter((r) => r.priceChange && monthKey(r.priceChange.date) === key && r.priceChange.to > r.priceChange.from)
  const recurringMonthly = exp.filter((r) => r.active).reduce((s, r) => s + r.monthly, 0)
  const end = key >= monthKey(today) ? today : endOf(key)
  const hasWealth = d.accounts.some(holdsBalance) || d.privateAssets.length > 0 || !!d.loans?.length
  const netWorth = hasWealth
    ? (() => {
        const e = netWorthAt(d, end, { pension: false }, today).net
        const p = netWorthAt(d, endOf(prevKey), { pension: false }, today).net
        return { end: e, change: e - p }
      })()
    : null
  const rate = cur.inc > 0 ? ((cur.inc - cur.exp) / cur.inc) * 100 : null
  const flows12 = monthFlows(d.transactions, ci, key, 12)

  // Text.
  const kr = (n: number) => formatKr(n)
  const name = monthLabel(key, 'name')
  const bullets: string[] = []
  const ongoing = key === monthKey(today)
  if (cur.inc || cur.exp) {
    bullets.push(
      `${ongoing ? `Hittills i ${name}` : `I ${name}`} kom ${kr(cur.inc)} in och ${kr(cur.exp)} gick till utgifter, ${cur.net >= 0 ? `ett överskott på ${kr(cur.net)}` : `ett underskott på ${kr(-cur.net)}`}${rate !== null ? ` (sparkvot ${Math.round(rate)} %)` : ''}.`
    )
  }
  const pp = pct(cur.exp, prev.exp)
  const py = pct(cur.exp, lastYear.exp)
  const dir = (p: number) => (p >= 0 ? `${Math.round(p)} % högre` : `${Math.round(-p)} % lägre`)
  if (pp !== null || py !== null) {
    const parts = [pp !== null ? `${dir(pp)} än i ${monthLabel(prevKey, 'name')}` : null, py !== null ? `${dir(py)} än i ${monthLabel(yearKey)}` : null].filter(Boolean)
    bullets.push(`Utgifterna var ${parts.join(' och ')}.`)
  }
  const deltas = cats.filter((r) => r.id !== UNCAT).map((r) => ({ id: r.id, d: r.cur - r.prev }))
  const up = [...deltas].sort((x, z) => z.d - x.d)[0]
  const down = [...deltas].sort((x, z) => x.d - z.d)[0]
  if (up && up.d > 500) bullets.push(`Störst ökning: ${catName(up.id)}, ${kr(up.d)} mer än förra månaden.`)
  if (down && down.d < -500) bullets.push(`Störst minskning: ${catName(down.id)}, ${kr(-down.d)} mindre än förra månaden.`)
  if (biggest[0]) bullets.push(`Största enskilda utgift: ${biggest[0].description}, ${kr(-biggest[0].amount)} (${biggest[0].date}).`)
  if (raised.length) bullets.push(`Prishöjning: ${raised.map((r) => `${r.name} ${kr(r.priceChange!.from)} → ${kr(r.priceChange!.to)}`).join(', ')}.`)
  if (newRec.length) bullets.push(`Nya återkommande betalningar: ${newRec.map((r) => `${r.name} (${kr(r.amount)})`).join(', ')}.`)
  if (netWorth) bullets.push(`Nettoförmögenheten (utan pension) ${netWorth.change >= 0 ? 'ökade' : 'minskade'} med ${kr(Math.abs(netWorth.change))} till ${kr(netWorth.end)}.`)

  return { key, prevKey, yearKey, cur, prev, lastYear, rate, cats, biggest, newRec, raised, recurringMonthly, netWorth, flows12, bullets }
}
