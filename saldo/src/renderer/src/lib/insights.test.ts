import { describe, expect, it } from 'vitest'
import { emptyData, seedData } from '@/data/seed'
import { computeAlerts } from './alerts'
import { balanceAt, catIndex, importSources, totalBalance } from './analytics'
import { forecastMonth, untilPayday } from './forecast'
import { interestDeduction, loanTotals, monthsToPayoff, rateShock, valueAt } from './loans'
import { netWorthAt, netWorthSeries } from './networth'
import { addMonthsIso, detectRecurring, upcoming } from './recurring'
import { monthReport } from './report'
import type { AppData, Loan, Transaction } from './types'

const TODAY = '2026-11-24'

/** Syntetisk data: Alex med lön, hyra, en prenumeration som höjs och vardagsköp. */
function synthetic(): AppData {
  const d = emptyData(TODAY)
  d.accounts.push({ id: 'acc', name: 'Lönekonto', bank: 'Testbanken', logo: 'TB', logoBg: '#000', kind: 'bank', meta: '', openingBalance: 20000, updatedAt: `${TODAY}T06:00` })
  const tx: Transaction[] = []
  let n = 0
  const add = (date: string, description: string, amount: number, categoryId: string | null) => tx.push({ id: `t${n++}`, date, description, raw: description, accountId: 'acc', amount, categoryId, source: 'manual' })
  for (let m = 0; m < 12; m++) {
    const k = addMonthsIso('2025-12-01', m).slice(0, 7)
    if (`${k}-25` <= TODAY) add(`${k}-25`, 'Lön Testbolaget', 30000, 'lon')
    if (`${k}-27` <= TODAY) add(`${k}-27`, 'Hyresvärden AB', -9000, 'bolan')
    if (`${k}-05` <= TODAY) add(`${k}-05`, 'Streamingtjänsten', m >= 10 ? -159 : -129, 'str')
    for (const day of ['03', '11', '19']) if (`${k}-${day}` <= TODAY) add(`${k}-${day}`, `Matbutiken ${day}`, -(800 + Number(day) * 10), 'liv')
  }
  // Ovanligt stort köp och en dubbeldragning.
  add('2026-11-20', 'Elektronikbutiken', -14990, 'hem')
  add('2026-11-21', 'Restaurangen', -640, 'rest')
  add('2026-11-21', 'Restaurangen', -640, 'rest')
  d.transactions = tx
  return d
}

describe('återkommande', () => {
  const d = synthetic()
  const ci = catIndex(d.categories)
  const rec = detectRecurring(d, ci, TODAY)
  const by = (name: string) => rec.find((r) => r.name.startsWith(name))

  it('hittar lön, hyra och prenumeration men inte vardagsköp', () => {
    expect(by('Lön')?.kind).toBe('income')
    expect(by('Lön')?.cadence).toBe('månad')
    expect(by('Hyresvärden')?.amount).toBe(9000)
    expect(by('Streaming')?.cadence).toBe('månad')
    expect(rec.some((r) => r.name.startsWith('Matbutiken'))).toBe(false)
    expect(rec.some((r) => r.name.startsWith('Restaurangen'))).toBe(false)
  })

  it('upptäcker prishöjning och räknar årskostnad', () => {
    const s = by('Streaming')!
    expect(s.priceChange).toEqual({ from: 129, to: 159, date: '2026-10-05' })
    expect(s.amount).toBe(159)
    expect(by('Hyresvärden')!.yearly).toBeCloseTo(108000, 0)
  })

  it('nästa datum och kommande dragningar', () => {
    expect(by('Hyresvärden')!.next).toBe('2026-11-27')
    const due = upcoming(rec, '2026-11-25', '2026-12-31').map((x) => `${x.date} ${x.r.name}`)
    expect(due).toContain('2026-11-27 Hyresvärden AB')
    expect(due).toContain('2026-12-25 Lön Testbolaget')
    expect(addMonthsIso('2026-01-31', 1)).toBe('2026-02-28')
  })

  it('ignorerade handlare räknas inte', () => {
    const key = by('Streaming')!.key
    expect(detectRecurring({ ...d, recurringIgnore: [key] }, ci, TODAY).some((r) => r.key === key)).toBe(false)
  })
})

describe('prognos och varningar', () => {
  const d = synthetic()
  const ci = catIndex(d.categories)
  const rec = detectRecurring(d, ci, TODAY)
  const fc = forecastMonth(d, ci, rec, TODAY)

  it('prognosen = dragna + kända som återstår + rörliga', () => {
    expect(fc.dueExp.map((x) => x.r.name)).toEqual(['Hyresvärden AB'])
    expect(fc.projectedExp).toBeCloseTo(fc.spent + 9000 + fc.variableLeft, 6)
    expect(fc.daily).toHaveLength(30)
    expect(fc.daily[23].actual).toBeCloseTo(fc.spent, 6)
  })

  it('kvar till lönen', () => {
    const p = untilPayday(d, rec, fc.variablePerDay, TODAY)
    expect(p.payday?.date).toBe('2026-11-25')
    expect(p.days).toBe(1)
  })

  it('stort köp, dubbeldragning och prishöjning; stängda visas inte', () => {
    const a = computeAlerts(d, ci, rec, fc, TODAY)
    const ids = a.map((x) => x.id)
    expect(ids.some((x) => x.startsWith('big:'))).toBe(true)
    expect(ids.some((x) => x.startsWith('dup:'))).toBe(true)
    expect(ids.some((x) => x.startsWith('price:'))).toBe(true)
    const dismissed = computeAlerts({ ...d, dismissedAlerts: ids }, ci, rec, fc, TODAY)
    expect(dismissed).toHaveLength(0)
    const off = computeAlerts({ ...d, settings: { ...d.settings, alerts: { bigPurchase: false, duplicates: false, prices: false, pace: false, loans: false, income: false } } }, ci, rec, fc, TODAY)
    expect(off).toHaveLength(0)
  })

  it('utebliven lön varnar', () => {
    const late = { ...d, transactions: d.transactions.filter((t) => t.date !== '2026-10-25' && t.date !== '2026-11-25') }
    const r2 = detectRecurring(late, ci, '2026-10-30')
    const a = computeAlerts(late, ci, r2, null, '2026-10-30')
    expect(a.some((x) => x.id.startsWith('late:'))).toBe(true)
  })
})

describe('lån och nettoförmögenhet', () => {
  const loan: Loan = { id: 'l', name: 'Bolån', lender: 'Testbanken', kind: 'bolån', balance: 2000000, rate: 3, amortization: 4000, history: [{ date: '2025-11-01', value: 2048000 }, { date: TODAY, value: 2000000 }], updatedAt: TODAY }

  it('ränta efter skattereduktion och amorteringskrav', () => {
    expect(interestDeduction(60000)).toBe(18000)
    expect(interestDeduction(150000)).toBe(30000 + 50000 * 0.21)
    const t = loanTotals([loan], { name: 'Hus', value: 2500000, history: [], updatedAt: TODAY })
    expect(t.interestMonth).toBe(5000)
    expect(t.interestMonthNet).toBe(3500)
    expect(t.ltv).toBe(0.8)
    expect(t.requiredAmortPct).toBe(2)
    expect(monthsToPayoff(loan)).toBe(500)
    expect(rateShock([loan], 1).diff).toBeCloseTo((2000000 * 0.01 * 0.7) / 12, 6)
  })

  it('studielån ger ingen skattereduktion', () => {
    const csn: Loan = { ...loan, id: 'c', kind: 'studielån', balance: 100000, rate: 1.2 }
    const t = loanTotals([csn])
    expect(t.interestMonthNet).toBeCloseTo(t.interestMonth, 6)
  })

  it('värde vid datum', () => {
    expect(valueAt(loan.history, '2026-01-01', 0)).toBe(2048000)
    expect(valueAt(loan.history, '2020-01-01', 0)).toBe(2048000)
    expect(valueAt([], '2026-01-01', 7)).toBe(7)
  })

  it('nettoförmögenhet = konton + sparande + bostad − lån', () => {
    const d = synthetic()
    d.loans = [loan]
    d.property = { name: 'Hus', value: 2500000, history: [{ date: TODAY, value: 2500000 }], updatedAt: TODAY }
    d.privateAssets = [{ id: 'isk', name: 'ISK', value: 100000, sub: '', color: '#000' }]
    const now = netWorthAt(d, TODAY, { pension: false }, TODAY)
    const cash = d.accounts[0].openingBalance + d.transactions.reduce((s, t) => s + t.amount, 0)
    expect(now.net).toBeCloseTo(cash + 100000 + 2500000 - 2000000, 6)
    const s = netWorthSeries(d, TODAY, 12, { pension: false })
    expect(s).toHaveLength(12)
    expect(s[11].date).toBe(TODAY)
    expect(s[0].date).toBe('2025-12-31')
  })
})

describe('månadsrapport', () => {
  it('jämför med förra månaden och samma månad i fjol', () => {
    const d = seedData(new Date(2026, 10, 24))
    const ci = catIndex(d.categories)
    const rec = detectRecurring(d, ci, TODAY)
    const r = monthReport(d, ci, rec, '2026-10', TODAY, (id) => id)
    expect(r.prevKey).toBe('2026-09')
    expect(r.yearKey).toBe('2025-10')
    expect(r.cur.exp).toBeGreaterThan(0)
    expect(r.lastYear.exp).toBeGreaterThan(0)
    expect(r.bullets.join(' ')).toMatch(/oktober 2025/)
    expect(r.cats.reduce((s, x) => s + x.cur, 0)).toBeCloseTo(r.cur.exp, 0)
    expect(r.netWorth).not.toBeNull()
  })

  it('demon har lån, bostad och en prishöjning', () => {
    const d = seedData(new Date(2026, 10, 24))
    expect(d.loans?.length).toBe(2)
    expect(d.property?.value).toBeGreaterThan(0)
    const rec = detectRecurring(d, catIndex(d.categories), TODAY)
    expect(rec.find((r) => r.name.startsWith('Netflix'))?.priceChange?.to).toBe(149)
  })
})

describe('importkällor', () => {
  it('kort och filimporter har inget saldo men deras köp räknas som utgifter', () => {
    const d = synthetic()
    d.accounts.push({ id: 'kort', name: 'Kreditkortet', bank: 'Kortbolaget', logo: 'KB', logoBg: '#000', kind: 'card', meta: '', openingBalance: 0, updatedAt: `${TODAY}T06:00` })
    d.transactions.push({ id: 'k1', date: '2026-11-10', description: 'Bokhandeln', raw: 'Bokhandeln', accountId: 'kort', amount: -2500, categoryId: 'hem', source: 'manual' })
    const before = totalBalance({ ...d, accounts: d.accounts.filter((a) => a.id !== 'kort') })
    expect(totalBalance(d)).toBeCloseTo(before, 6)
    expect(balanceAt(d, TODAY)).toBeCloseTo(before, 6)
    expect(importSources(d).map((a) => a.id)).toEqual(['kort'])
    expect(netWorthAt(d, TODAY, { pension: false }, TODAY).cash).toBeCloseTo(before, 6)
    const ci = catIndex(d.categories)
    const r = monthReport(d, ci, [], '2026-11', TODAY, (id) => id)
    expect(r.biggest.some((t) => t.id === 'k1')).toBe(true)
  })
})
