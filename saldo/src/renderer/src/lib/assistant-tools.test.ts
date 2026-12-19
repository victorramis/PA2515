import { describe, expect, it } from 'vitest'
import { demoHousehold, seedData } from '@/data/seed'
import { availableTools, compound, monthRange, runTool, TOOLS, validateInput } from './assistant-tools'
import { newHousehold } from './household'
import type { AppData } from './types'

const today = new Date(2026, 10, 20)
function data(withHousehold = true): AppData {
  const d = seedData(today)
  if (withHousehold) d.household = demoHousehold(d, '2026-11-20')
  else delete d.household
  return d
}
const run = (d: AppData, name: string, input: unknown = {}, locked = false, anonymize = false) => runTool({ d, today, anonymize }, locked, name, input)

describe('verktygen för Claude', () => {
  it('låst: bara gemensamma verktyg, och privata verktyg nekas även om Claude försöker', () => {
    const d = data()
    const names = availableTools(d, true).map((t) => t.name)
    expect(names).toEqual(expect.arrayContaining(['gemensam_oversikt', 'gemensamma_kostnader', 'kategorier', 'rakna_sparande']))
    expect(names).not.toContain('ekonomi_oversikt')
    expect(names).not.toContain('sok_transaktioner')
    const r = run(d, 'sok_transaktioner', {}, true)
    expect(r.ok).toBe(false)
    expect(r.content).toMatch(/låsta/)
  })

  it('utan gemensam ekonomi finns inga gemensamma verktyg', () => {
    const names = availableTools(data(false), false).map((t) => t.name)
    expect(names).not.toContain('gemensam_oversikt')
    expect(names).toContain('ekonomi_oversikt')
  })

  it('kontrollerar indata mot schemat', () => {
    const t = TOOLS.find((x) => x.name === 'rakna_sparande')!
    expect(validateInput(t.input_schema, { manadsbelopp: 1000, avkastning_pct: 5, ar: 10 })).toBeNull()
    expect(validateInput(t.input_schema, { manadsbelopp: '1000', avkastning_pct: 5, ar: 10 })).toMatch(/tal/)
    expect(validateInput(t.input_schema, { avkastning_pct: 5, ar: 10 })).toMatch(/saknas/)
    expect(validateInput(t.input_schema, { manadsbelopp: 1, avkastning_pct: 5, ar: 1.5 })).toMatch(/heltal/)
    expect(validateInput(t.input_schema, { manadsbelopp: 1, avkastning_pct: 5, ar: 1, extra: 1 })).toMatch(/Okänt/)
    const s = TOOLS.find((x) => x.name === 'sok_transaktioner')!
    expect(validateInput(s.input_schema, { typ: 'konstig' })).toMatch(/något av/)
    expect(run(data(), 'finns_inte').ok).toBe(false)
  })

  it('ränta på ränta', () => {
    // 1 000 kr i månaden i 10 år utan avkastning blir 120 000 kr.
    expect(compound(0, 1000, 0, 10).slutvarde).toBe(120000)
    // 100 000 kr med 7 % i 10 år ≈ 196 715 kr.
    expect(compound(100000, 0, 7, 10).slutvarde).toBeCloseTo(196715, -1)
    const t = compound(100000, 0, 0, 1, 1)
    expect(t.slutvarde).toBe(99000)
    expect(t.skatt).toBe(1000)
  })

  it('månadsintervall: standard är 12 månader till och med innevarande', () => {
    const m = monthRange(today)
    expect(m).toHaveLength(12)
    expect(m[0]).toBe('2025-12')
    expect(m[11]).toBe('2026-11')
    expect(monthRange(today, '2026-09', '2026-10')).toEqual(['2026-09', '2026-10'])
  })

  it('översikt, kategorier, sökning och återkommande kostnader ger sammanställningar', () => {
    const d = data()
    const o = JSON.parse(run(d, 'ekonomi_oversikt').content)
    expect(o.per_manad).toHaveLength(12)
    expect(o.konton.length + o.importkallor.length).toBe(d.accounts.length)
    expect(o.importkallor.map((x: { namn: string }) => x.namn)).toContain('American Express Platinum')
    const k = JSON.parse(run(d, 'utgifter_per_kategori', { fran: '2026-08', till: '2026-10' }).content)
    expect(k.rader.length).toBeGreaterThan(2)
    expect(Object.keys(k.rader[0].per_manad)).toEqual(['2026-08', '2026-09', '2026-10'])
    expect(JSON.parse(run(d, 'utgifter_per_kategori', { kategori: 'finns inte alls' }).content).fel).toBeTruthy()
    const s = JSON.parse(run(d, 'sok_transaktioner', { typ: 'utgift', max_rader: 5 }).content)
    expect(s.rader.length).toBeLessThanOrEqual(5)
    expect(s.antal_traffar).toBeGreaterThan(5)
    const a = JSON.parse(run(d, 'aterkommande_kostnader').content)
    expect(Array.isArray(a.kostnader)).toBe(true)
    expect(run(d, 'pension_och_tillgangar').ok).toBe(true)
    expect(run(d, 'storsta_handlare', { antal: 3 }).ok).toBe(true)
  })

  it('gemensamt: avräkning per månad, och namnen kan döljas', () => {
    const d = data(false)
    d.household = { ...newHousehold({ myName: 'Alex', partnerName: 'Kim', start: '2026-01-01', myIncome: 60000, partnerIncome: 40000, autoCats: [] }) }
    d.household.items.push({ id: 'i1', date: '2026-11-05', description: 'Hyra', amount: -10000, paidBy: 'me', split: 'inkomst', categoryId: null })
    const g = JSON.parse(run(d, 'gemensam_oversikt', { fran: '2026-11', till: '2026-11' }).content)
    expect(g.per_manad[0].avrakning).toBe('Kim betalar 4000 kr till Alex')
    expect(g.fordelning_efter_inkomst_pct).toEqual({ Alex: 60, Kim: 40 })
    const anon = run(d, 'gemensam_oversikt', { fran: '2026-11', till: '2026-11' }, false, true).content
    expect(anon).not.toMatch(/Alex|Kim/)
    expect(JSON.parse(anon).per_manad[0].avrakning).toBe('Sambon betalar 4000 kr till Du')
    const c = JSON.parse(run(d, 'gemensamma_kostnader', { fran: '2026-11', till: '2026-11', vy: 'sambons_del' }, true).content)
    expect(c.rader[0].summa).toBe(4000)
  })
})
