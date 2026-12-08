import { isExpense, type CatIndex } from './analytics'
import { daysBetween, formatKr, monthKey, monthLabel } from './format'
import type { MonthForecast } from './forecast'
import type { Recurring } from './recurring'
import { recurringKey, stepDate } from './recurring'
import type { AlertSettings, AppData, Transaction } from './types'

/**
 * Varningar i appen. Allt räknas fram ur datan; inget skickas någonstans. Varje varning har ett
 * stabilt id så att den kan stängas och inte visas igen.
 */

export interface Alert {
  id: string
  kind: keyof AlertSettings | 'consent'
  level: 'warn' | 'info' | 'neg'
  title: string
  detail: string
  /** Länk i appen. */
  to: string
  date: string
}

export const DEFAULT_ALERTS: AlertSettings = { bigPurchase: true, duplicates: true, prices: true, pace: true, loans: true, income: true }
export const alertSettings = (d: AppData): AlertSettings => ({ ...DEFAULT_ALERTS, ...d.settings.alerts })

const kr = (n: number) => formatKr(n)

export function computeAlerts(d: AppData, ci: CatIndex, rec: Recurring[], fc: MonthForecast | null, today: string): Alert[] {
  const s = alertSettings(d)
  const out: Alert[] = []
  const recent = d.transactions.filter((t) => t.date <= today && daysBetween(t.date, today) <= 14)
  const recIds = new Set(rec.flatMap((r) => r.txIds))

  // Ovanligt stort köp: minst 3 000 kr och mer än fyra gånger det vanliga beloppet i kategorin (senaste året,
  // utom de två senaste veckorna).
  if (s.bigPurchase) {
    const byCat = new Map<string, number[]>()
    for (const t of d.transactions) {
      if (t.amount >= 0 || !isExpense(t, ci) || daysBetween(t.date, today) > 365 || daysBetween(t.date, today) <= 14) continue
      const k = t.categoryId ?? ''
      const arr = byCat.get(k)
      if (arr) arr.push(-t.amount)
      else byCat.set(k, [-t.amount])
    }
    const med = (xs: number[]) => {
      const a = [...xs].sort((x, y) => x - y)
      return a[Math.floor(a.length / 2)] ?? 0
    }
    for (const t of recent) {
      if (t.amount > -3000 || !isExpense(t, ci) || recIds.has(t.id)) continue
      const m = med(byCat.get(t.categoryId ?? '') ?? [])
      // Utan historik i kategorin: bara riktigt stora köp.
      if (m ? -t.amount < m * 4 : -t.amount < 5000) continue
      out.push({ id: `big:${t.id}`, kind: 'bigPurchase', level: 'info', title: `Stort köp: ${t.description}`, detail: `${kr(-t.amount)} den ${t.date}${m ? `, mot normalt ${kr(m)} i kategorin` : ''}.`, to: `/transaktioner?tx=${t.id}&manad=${monthKey(t.date)}`, date: t.date })
    }
  }

  // Möjlig dubbeldragning: samma handlare, konto och belopp inom två dagar.
  if (s.duplicates) {
    const sorted = d.transactions.filter((t) => t.amount < 0 && daysBetween(t.date, today) <= 30 && t.date <= today).sort((a, b) => (a.date < b.date ? -1 : 1))
    const seen = new Set<string>()
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i]
      for (let j = i + 1; j < sorted.length && daysBetween(a.date, sorted[j].date) <= 2; j++) {
        const b = sorted[j]
        if (b.accountId !== a.accountId || b.amount !== a.amount || recurringKey(a) !== recurringKey(b) || Math.abs(a.amount) < 50) continue
        if (isSmallEveryday(a)) continue
        const id = `dup:${a.id}:${b.id}`
        if (seen.has(id)) continue
        seen.add(id)
        out.push({ id, kind: 'duplicates', level: 'warn', title: `Möjlig dubbeldragning: ${a.description}`, detail: `${kr(-a.amount)} drogs ${a.date === b.date ? `två gånger den ${a.date}` : `den ${a.date} och ${b.date}`}.`, to: `/transaktioner?tx=${b.id}&manad=${monthKey(b.date)}`, date: b.date })
      }
    }
  }

  // Prishöjning på återkommande betalning, de senaste 60 dagarna.
  if (s.prices) {
    for (const r of rec) {
      if (r.kind !== 'expense' || !r.priceChange || r.priceChange.to <= r.priceChange.from || daysBetween(r.priceChange.date, today) > 60) continue
      const pc = r.priceChange
      const perYear = (pc.to - pc.from) * (r.yearly / Math.max(1, r.avg))
      out.push({ id: `price:${r.key}:${pc.date}`, kind: 'prices', level: 'warn', title: `${r.name} har höjt priset`, detail: `Från ${kr(pc.from)} till ${kr(pc.to)} (${pc.date}), ungefär ${kr(perYear)} mer per år.`, to: '/aterkommande', date: pc.date })
    }
    // Nya återkommande dragningar (första gången de senaste 45 dagarna).
    for (const r of rec) {
      if (r.kind !== 'expense' || !r.active || daysBetween(r.first, today) > 75 || r.count > 3) continue
      out.push({ id: `new:${r.key}`, kind: 'prices', level: 'info', title: `Ny återkommande betalning: ${r.name}`, detail: `${kr(r.amount)} per ${r.cadence}, sedan ${r.first}.`, to: '/aterkommande', date: r.last })
    }
  }

  // Inkomst som uteblivit: en månadsinkomst som är mer än fyra dagar sen.
  if (s.income) {
    for (const r of rec) {
      if (r.kind !== 'income' || r.cadence !== 'månad' || r.count < 3) continue
      const expected = stepDate(r.last, r.cadence)
      const late = daysBetween(expected, today)
      if (late >= 4 && late <= 25) out.push({ id: `late:${r.key}:${expected}`, kind: 'income', level: 'warn', title: `${r.name} har inte kommit`, detail: `Brukar komma runt den ${Number(expected.slice(8))}:e (${kr(r.amount)}). Väntad ${expected}.`, to: '/aterkommande', date: today })
    }
  }

  // Utgiftstakten: prognosen ligger mer än 15 % över snittet.
  if (s.pace && fc && fc.avgExp > 0 && fc.daysLeft > 2 && fc.projectedExp > fc.avgExp * 1.15) {
    const over = fc.projectedExp - fc.avgExp
    out.push({ id: `pace:${fc.key}`, kind: 'pace', level: 'warn', title: `Utgifterna ligger högt i ${monthLabel(fc.key, 'name')}`, detail: `Med nuvarande takt landar månaden på ungefär ${kr(fc.projectedExp)}, ${kr(over)} över snittet.`, to: '/prognos', date: today })
  }

  // Bunden ränta som löper ut inom 60 dagar.
  if (s.loans) {
    for (const l of d.loans ?? []) {
      if (!l.fixedUntil) continue
      const left = daysBetween(today, l.fixedUntil)
      if (left < -10 || left > 60) continue
      out.push({ id: `fixed:${l.id}:${l.fixedUntil}`, kind: 'loans', level: left <= 14 ? 'warn' : 'info', title: `Räntebindningen för ${l.name} löper ut ${left < 0 ? 'har löpt ut' : left === 0 ? 'i dag' : `om ${left} dagar`}`, detail: `${l.fixedUntil}. Jämför erbjudanden och välj ny bindningstid i tid.`, to: '/lan', date: today })
    }
  }

  // Bankkopplingar som löper ut (visas också som banner på Översikt).
  for (const a of d.accounts) {
    if (a.kind !== 'bank' || !a.consentUntil) continue
    const left = daysBetween(today, a.consentUntil)
    if (left > d.settings.consentReminder) continue
    out.push({ id: `consent:${a.id}:${a.consentUntil}`, kind: 'consent', level: left < 0 ? 'neg' : 'warn', title: left < 0 ? `Bankkopplingen till ${a.bank} har gått ut` : `Bankkopplingen till ${a.bank} löper ut ${left === 0 ? 'i dag' : `om ${left} dagar`}`, detail: `${a.name}. Förnya med BankID.`, to: `/konton?fornya=${a.id}`, date: today })
  }

  const dismissed = new Set(d.dismissedAlerts ?? [])
  const rank = { neg: 0, warn: 1, info: 2 }
  return out.filter((a) => !dismissed.has(a.id)).sort((a, b) => rank[a.level] - rank[b.level] || (a.date < b.date ? 1 : -1))
}


/** Kaffe, parkering och liknande kan köpas två gånger samma dag med samma belopp. */
function isSmallEveryday(t: Transaction): boolean {
  return Math.abs(t.amount) < 200
}
