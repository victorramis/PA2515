import { describe, expect, it } from 'vitest'
import { defaultScenarios, simulate, warnings } from './pension-sim'

const inp = { birthYear: 1989, currentAge: 37, capital: [1012400, 412900, 621700, 137300] }

describe('pensionsmodellen', () => {
  const sc = defaultScenarios()
  it('räknar år för år från 37 till 90', () => {
    const r = simulate(sc.a50, inp)
    expect(r.rows[0].a).toBe(37)
    expect(r.rows.at(-1)!.a).toBe(90)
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

describe('inkomstpension enligt reglerna', () => {
  it('räknas upp med inkomstindex och betalas ut som behållning / delningstal, livsvarigt', async () => {
    const { delningstal } = await import('./pension-sim')
    const sc = defaultScenarios().a50 // ny pensionsrätt 4 800 kr/mån till 50 år, uttag från 65
    const rows = simulate(sc, inp).rows
    // Förväntad behållning vid 65: 1 012 400 kr räknas upp 1,6 % per år, insättningar till 50 år.
    let k = inp.capital[0]
    for (let a = 37; a < 65; a++) k = k * 1.016 + (a < 50 ? 4800 * 12 : 0)
    const at65 = rows.find((r) => r.a === 65)!
    expect(at65.payG[0]).toBeCloseTo(k / delningstal(65), 0)
    expect(delningstal(65)).toBeGreaterThan(18)
    expect(delningstal(65)).toBeLessThan(19.5)
    // Konstant realt (inkomstindex = normen 1,6 %) och livsvarigt, hela vägen till 90.
    expect(rows.find((r) => r.a === 80)!.payG[0]).toBeCloseTo(at65.payG[0], 0)
    expect(rows.find((r) => r.a === 90)!.payG[0]).toBeCloseTo(at65.payG[0], 0)
    // Lägre löneutveckling ger lägre pension (och sjunkande efter start).
    const low = simulate({ ...sc, rI: 0.5 }, inp).rows
    expect(low.find((r) => r.a === 65)!.payG[0]).toBeLessThan(at65.payG[0])
    expect(low.find((r) => r.a === 80)!.payG[0]).toBeLessThan(low.find((r) => r.a === 65)!.payG[0])
    console.log('inkomstpension/mån vid 65:', Math.round(at65.payG[0] / 12), 'kapital vid 65:', Math.round(k))
  })
})

describe('fakturering via eget företag', () => {
  it('fyller på kassan efter bolagsskatt, bara mellan valda åldrar', () => {
    const base = defaultScenarios().a50 // lön/utdelning från 50 till 54
    const sc = { ...base, inv: 100000, invFrom: 40, invTo: 44 }
    const a = simulate(base, inp).rows
    const b = simulate(sc, inp).rows
    const r = (rows: typeof a, age: number) => rows.find((x) => x.a === age)!
    // Ingen lön under åren 40–44: hela vinsten 1,2 mn beskattas med 20,6 %.
    expect(r(b, 40).invoiced).toBe(1200000)
    expect(r(b, 40).corpTax).toBeCloseTo(1200000 * 0.206, 0)
    expect(r(b, 39).invoiced).toBe(0)
    expect(r(b, 45).invoiced).toBe(0)
    // Kassan ökar med fakturerat efter skatt (plus avkastning på det).
    expect(r(b, 40).hold - r(a, 40).hold).toBeCloseTo(1200000 * 0.794, 0)
    expect(r(b, 44).hold - r(a, 44).hold).toBeGreaterThan(5 * 1200000 * 0.794)
  })
  it('lön och arbetsgivaravgift dras av innan vinstskatt', () => {
    const sc = { ...defaultScenarios().a50, inv: 50000, invFrom: 50, invTo: 50 } // lön 30 000/mån från 50
    const row = simulate(sc, inp).rows.find((x) => x.a === 50)!
    const salaryCost = 30000 * 12 * (1 + 0.3142)
    expect(row.corpTax).toBeCloseTo((600000 - salaryCost) * 0.206, 0)
  })
  it('räknas inte utan eget företag', async () => {
    const { withoutHolding } = await import('./pension-map')
    const sc = withoutHolding({ ...defaultScenarios().a50, inv: 100000, invFrom: 40, invTo: 44 })
    expect(simulate(sc, inp).rows.find((x) => x.a === 40)!.invoiced).toBe(0)
  })
})
