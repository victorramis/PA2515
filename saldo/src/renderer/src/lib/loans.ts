import type { Loan, Property, ValuePoint } from './types'

/**
 * Lån: räntekostnad, skattereduktion för ränteutgifter, belåningsgrad och amorteringskrav.
 *
 * Skattereduktion: 30 % av ränteutgifterna upp till 100 000 kr per år och person, 21 % på det som
 * överstiger. Amorteringskravet (bolån, Finansinspektionen): minst 2 % per år av ursprungligt
 * belopp vid belåningsgrad över 70 %, minst 1 % över 50 %. Förenklat: dagens skuld och värde används.
 * Det skärpta kravet för höga skulder i förhållande till inkomsten räknas inte med här.
 */

export const LOAN_KINDS: Loan['kind'][] = ['bolån', 'billån', 'studielån', 'privatlån', 'annat']

/** Räntekostnad per månad före skattereduktion. */
export const monthlyInterest = (l: Pick<Loan, 'balance' | 'rate'>) => (l.balance * l.rate) / 100 / 12

/** Skattereduktion för ränteutgifter under ett år. */
export function interestDeduction(yearlyInterest: number): number {
  const y = Math.max(0, yearlyInterest)
  return Math.min(y, 100000) * 0.3 + Math.max(0, y - 100000) * 0.21
}

export interface LoanTotals {
  debt: number
  mortgage: number
  interestMonth: number
  /** Efter skattereduktion (räknat på alla lån tillsammans, studielån har ingen avdragsrätt). */
  interestMonthNet: number
  amortMonth: number
  /** Snittränta viktad med skulden. */
  avgRate: number
  ltv: number | null
  requiredAmortPct: number
  requiredAmortMonth: number
}

export function loanTotals(loans: Loan[], property?: Property): LoanTotals {
  const debt = loans.reduce((s, l) => s + l.balance, 0)
  const mortgage = loans.filter((l) => l.kind === 'bolån').reduce((s, l) => s + l.balance, 0)
  const interestMonth = loans.reduce((s, l) => s + monthlyInterest(l), 0)
  // CSN-lån ger ingen skattereduktion.
  const deductible = loans.filter((l) => l.kind !== 'studielån').reduce((s, l) => s + monthlyInterest(l), 0) * 12
  const interestMonthNet = interestMonth - interestDeduction(deductible) / 12
  const amortMonth = loans.reduce((s, l) => s + l.amortization, 0)
  const ltv = property && property.value > 0 && mortgage > 0 ? mortgage / property.value : null
  const requiredAmortPct = ltv === null ? 0 : ltv > 0.7 ? 2 : ltv > 0.5 ? 1 : 0
  return {
    debt,
    mortgage,
    interestMonth,
    interestMonthNet,
    amortMonth,
    avgRate: debt ? loans.reduce((s, l) => s + l.balance * l.rate, 0) / debt : 0,
    ltv,
    requiredAmortPct,
    requiredAmortMonth: (mortgage * requiredAmortPct) / 100 / 12
  }
}

/** Hur mycket ändras räntekostnaden per månad efter skattereduktion om räntan ändras med delta procentenheter? */
export function rateShock(loans: Loan[], delta: number): { before: number; after: number; diff: number } {
  const t = loanTotals(loans)
  const shifted = loans.map((l) => ({ ...l, rate: Math.max(0, l.rate + delta) }))
  const u = loanTotals(shifted)
  return { before: t.interestMonthNet, after: u.interestMonthNet, diff: u.interestMonthNet - t.interestMonthNet }
}

/** Månader tills lånet är betalt med nuvarande amortering (null = amorteras inte). */
export function monthsToPayoff(l: Pick<Loan, 'balance' | 'amortization'>): number | null {
  if (l.balance <= 0) return 0
  if (l.amortization <= 0) return null
  return Math.ceil(l.balance / l.amortization)
}

/** Värdet vid ett datum: den senaste punkten till och med datumet, annars den första kända. */
export function valueAt(points: ValuePoint[], iso: string, fallback: number): number {
  if (!points.length) return fallback
  let best: ValuePoint | null = null
  for (const p of points) if (p.date <= iso && (!best || p.date >= best.date)) best = p
  if (best) return best.value
  return [...points].sort((a, b) => (a.date < b.date ? -1 : 1))[0].value
}

/** Lägger till en punkt i historiken (ersätter en punkt samma dag). */
export function pushPoint(points: ValuePoint[] | undefined, date: string, value: number): ValuePoint[] {
  const out = (points ?? []).filter((p) => p.date !== date)
  out.push({ date, value })
  return out.sort((a, b) => (a.date < b.date ? -1 : 1))
}

export const loanBalanceAt = (l: Loan, iso: string) => valueAt(l.history.length ? l.history : [{ date: l.updatedAt, value: l.balance }], iso, l.balance)
