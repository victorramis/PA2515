import { accountBalance, holdsBalance, isExpense, isIncome, type CatIndex } from './analytics'
import { addDays, daysBetween, monthKey, shiftMonth } from './format'
import { upcoming, type Due, type Recurring } from './recurring'
import type { AppData } from './types'

/**
 * Prognos för innevarande månad och fram till nästa lön.
 *
 * Utgifter = det som redan dragits + kända återkommande dragningar som återstår + rörliga utgifter
 * för de återstående dagarna (snittet per dag för rörliga utgifter de tre senaste hela månaderna).
 * Inkomster = det som kommit in + återkommande inkomster som återstår.
 */

export interface MonthForecast {
  key: string
  daysInMonth: number
  daysLeft: number
  spent: number
  earned: number
  /** Återkommande dragningar och inkomster som återstår i månaden. */
  dueExp: Due[]
  dueInc: Due[]
  dueExpSum: number
  dueIncSum: number
  /** Rörliga utgifter per dag (snitt tre månader) och beräknat för resten av månaden. */
  variablePerDay: number
  variableLeft: number
  projectedExp: number
  projectedInc: number
  projectedNet: number
  /** Snittet för utgifter de tolv föregående månaderna (månader med utgifter). */
  avgExp: number
  /** Utgifter per dag hittills (kumulativt), och prognosen för resten av månaden. */
  daily: { day: number; actual?: number; projected?: number; avg: number }[]
}

const dim = (key: string) => new Date(Number(key.slice(0, 4)), Number(key.slice(5)), 0).getDate()

export function forecastMonth(d: AppData, ci: CatIndex, rec: Recurring[], today: string): MonthForecast {
  const key = monthKey(today)
  const days = dim(key)
  const dayNo = Number(today.slice(8))
  const recIds = new Set(rec.flatMap((r) => r.txIds))
  let spent = 0
  let earned = 0
  const perDay = new Array<number>(days + 1).fill(0)
  for (const t of d.transactions) {
    if (monthKey(t.date) !== key || t.date > today) continue
    if (isExpense(t, ci)) {
      spent += -t.amount
      perDay[Number(t.date.slice(8))] += -t.amount
    } else if (isIncome(t, ci)) earned += t.amount
  }
  // Rörliga utgifter: allt som inte hör till en återkommande post, tre hela månader bakåt.
  const prev = [1, 2, 3].map((i) => shiftMonth(key, -i))
  const prevSet = new Set(prev)
  let variable3 = 0
  const monthsWithData = new Set<string>()
  for (const t of d.transactions) {
    const mk = monthKey(t.date)
    if (!prevSet.has(mk) || !isExpense(t, ci)) continue
    monthsWithData.add(mk)
    if (!recIds.has(t.id)) variable3 += -t.amount
  }
  const daysPrev = [...monthsWithData].reduce((s, k) => s + dim(k), 0)
  const variablePerDay = daysPrev ? variable3 / daysPrev : 0
  const daysLeft = days - dayNo
  const end = `${key}-${String(days).padStart(2, '0')}`
  const due = upcoming(rec, addDays(today, 1), end)
  const dueExp = due.filter((x) => x.r.kind === 'expense')
  const dueInc = due.filter((x) => x.r.kind === 'income')
  const dueExpSum = dueExp.reduce((s, x) => s + x.r.avg, 0)
  const dueIncSum = dueInc.reduce((s, x) => s + x.r.avg, 0)
  const variableLeft = variablePerDay * daysLeft
  const projectedExp = spent + dueExpSum + variableLeft
  const projectedInc = earned + dueIncSum

  // Snitt för utgifter, tolv månader bakåt.
  const twelve = new Set(Array.from({ length: 12 }, (_, i) => shiftMonth(key, -i - 1)))
  const byMonth = new Map<string, number>()
  for (const t of d.transactions) {
    const mk = monthKey(t.date)
    if (twelve.has(mk) && isExpense(t, ci)) byMonth.set(mk, (byMonth.get(mk) ?? 0) - t.amount)
  }
  const vals = [...byMonth.values()].filter((v) => v > 0)
  const avgExp = vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : 0

  // Kumulativ kurva.
  const dueByDay = new Map<number, number>()
  dueExp.forEach((x) => dueByDay.set(Number(x.date.slice(8)), (dueByDay.get(Number(x.date.slice(8))) ?? 0) + x.r.avg))
  const daily: MonthForecast['daily'] = []
  let acc = 0
  let proj = 0
  for (let i = 1; i <= days; i++) {
    const row: MonthForecast['daily'][number] = { day: i, avg: (avgExp * i) / days }
    if (i <= dayNo) {
      acc += perDay[i]
      row.actual = acc
      if (i === dayNo) {
        proj = acc
        row.projected = acc
      }
    } else {
      proj += variablePerDay + (dueByDay.get(i) ?? 0)
      row.projected = proj
    }
    daily.push(row)
  }

  return {
    key,
    daysInMonth: days,
    daysLeft,
    spent,
    earned,
    dueExp,
    dueInc,
    dueExpSum,
    dueIncSum,
    variablePerDay,
    variableLeft,
    projectedExp,
    projectedInc,
    projectedNet: projectedInc - projectedExp,
    avgExp,
    daily
  }
}

export interface UntilPayday {
  /** Nästa lön (största återkommande inkomsten). */
  payday: Due | null
  days: number
  /** Kontot lönen kommer till och dess saldo nu. */
  accountId: string | null
  balance: number
  /** Kända dragningar fram till lönen (alla konton) och från lönekontot. */
  due: Due[]
  dueSum: number
  dueFromAccount: number
  variable: number
  /** Beräknat kvar på lönekontot dagen före lönen. */
  left: number
}

export function untilPayday(d: AppData, rec: Recurring[], variablePerDay: number, today: string): UntilPayday {
  const salaries = rec.filter((r) => r.kind === 'income' && r.active && r.cadence === 'månad').sort((a, b) => b.avg - a.avg)
  const main = salaries[0]
  if (!main) return { payday: null, days: 0, accountId: null, balance: 0, due: [], dueSum: 0, dueFromAccount: 0, variable: 0, left: 0 }
  let next = main.next
  if (next <= today) next = addDays(today, 1)
  const days = Math.max(0, daysBetween(today, next))
  const due = upcoming(rec, addDays(today, 1), addDays(next, -1)).filter((x) => x.r.kind === 'expense')
  const acc = d.accounts.find((a) => a.id === main.accountId)
  const balance = acc && holdsBalance(acc) ? accountBalance(acc, d.transactions) : 0
  const dueFromAccount = due.filter((x) => x.r.accountId === main.accountId).reduce((s, x) => s + x.r.avg, 0)
  const variable = variablePerDay * Math.max(0, days - 1)
  return {
    payday: { r: main, date: next },
    days,
    accountId: main.accountId,
    balance,
    due,
    dueSum: due.reduce((s, x) => s + x.r.avg, 0),
    dueFromAccount,
    variable,
    left: balance - dueFromAccount - variable
  }
}
