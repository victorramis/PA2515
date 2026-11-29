import { describe, expect, it } from 'vitest'
import { defaultScenarios, simulate, warnings } from './pension-sim'

const inp = { birthYear: 1989, currentAge: 37, capital: [1012400, 412900, 621700, 137300] }

describe('pensionsmodellen', () => {
  const sc = defaultScenarios()
  it('räknar år för år från 37 till 95', () => {
    const r = simulate(sc.a50, inp)
    expect(r.rows[0].a).toBe(37)
    expect(r.rows.at(-1)!.a).toBe(95)
    expect(r.rows[0].y).toBe(2026)
  })
  it('insättningar upphör när man slutar jobba', () => {
    const r = simulate(sc.a50, inp).rows
    expect(r.find((x) => x.a === 49)!.dep).toBeGreaterThan(0)
    expect(r.find((x) => x.a === 50)!.dep).toBe(0)
  })
  it('allmän pension betalas ut från vald startålder', () => {
    const r = simulate(sc.a50, inp).rows
    expect(r.find((x) => x.a === 64)!.payG[0]).toBe(0)
    expect(r.find((x) => x.a === 65)!.payG[0]).toBeGreaterThan(0)
  })
  it('jobba till 60 ger mer kapital vid 80 än sluta vid 45', () => {
    const w80 = (k: 'a45' | 'a60') => simulate(sc[k], inp).rows.find((x) => x.a === 80)!.w
    expect(w80('a60')).toBeGreaterThan(w80('a45'))
  })
  it('varnar för uttag som bryter mot reglerna', () => {
    const bad = { ...sc.a50, p: sc.a50.p.map((p, j) => (j === 0 ? { ...p, start: 61 } : j === 3 ? { ...p, start: 52, yrs: 3 } : p)) }
    const w = warnings(bad, simulate(bad, inp), inp, (n) => String(Math.round(n)))
    const t = w.map((x) => x.t).join(' | ')
    expect(t).toMatch(/Inkomstpension från 61 år går inte/)
    expect(t).toMatch(/IPS före 55 år går inte/)
    expect(t).toMatch(/IPS måste betalas ut under minst 5 år/)
  })
})

describe('utan holdingbolag', () => {
  it('räknar varken bolagskapital, försäljning, lön eller utdelning', async () => {
    const { withoutHolding } = await import('./pension-map')
    const A = defaultScenarios().a50
    const med = simulate(A, inp).rows
    const utan = simulate(withoutHolding(A), inp).rows
    expect(med.some((r) => r.hold > 0)).toBe(true)
    expect(utan.every((r) => r.hold === 0 && r.nHSal === 0 && r.nDiv === 0)).toBe(true)
    expect(utan.find((r) => r.a === 60)!.w).toBeLessThan(med.find((r) => r.a === 60)!.w)
  })
})

describe('andra utgiftsnivå från en viss ålder', () => {
  it('80 000 kr/mån från pension till 75 år, därefter 60 000 kr/mån', () => {
    const sc = defaultScenarios().a50
    sc.expR = 80000
    sc.exp2 = { from: 75, amount: 60000 }
    const rows = simulate(sc, inp).rows
    const at = (a: number) => rows.find((r) => r.a === a)!.exp
    expect(at(49)).toBe(sc.expW * 12)
    expect(at(50)).toBe(80000 * 12)
    expect(at(74)).toBe(80000 * 12)
    expect(at(75)).toBe(60000 * 12)
    expect(at(90)).toBe(60000 * 12)
    // Utan andra nivå: samma utgift hela vägen.
    const base = simulate({ ...sc, exp2: null }, inp).rows
    expect(base.find((r) => r.a === 80)!.exp).toBe(80000 * 12)
  })
})
