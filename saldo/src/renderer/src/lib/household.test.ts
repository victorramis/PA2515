import { describe, expect, it } from 'vitest'
import { seedData } from '@/data/seed'
import { catIndex } from './analytics'
import { removeTransactions } from './actions'
import { analysisTx, entries, incomeShares, newHousehold, removeEntries, settle, setEntrySplit, shareTx, type Entry, type Household } from './household'

const hh = (over: Partial<Household> = {}): Household => ({ ...newHousehold({ myName: 'Alex', partnerName: 'Kim', start: '2026-01-01', myIncome: 60000, partnerIncome: 40000, autoCats: [] }), ...over })
const e = (amount: number, paidBy: Entry['paidBy'], split: Entry['split'] = 'inkomst', date = '2026-11-15'): Entry => ({ key: String(Math.random()), date, description: 'x', amount: -amount, paidBy, split, categoryId: null })

describe('fördelning efter inkomst', () => {
  it('ny lön gäller från angivet datum', () => {
    const h = hh()
    h.incomes.push({ id: 'n', who: 'partner', from: '2026-06-15', amount: 60000 })
    expect(incomeShares(h, '2026-06-14').partner).toBeCloseTo(0.4, 6)
    expect(incomeShares(h, '2026-06-15').partner).toBeCloseTo(0.5, 6)
  })

  it('räknar som Excel-formeln: boende och kort × sambons andel − sambons utlägg × din andel', () => {
    // Boende 20 000 och kort 5 000 betalt av Alex, 1 000 betalt av Kim: 0,4 × 25 000 − 0,6 × 1 000.
    const r = settle(hh(), [e(20000, 'me'), e(5000, 'me'), e(1000, 'partner')])
    expect(r.net).toBeCloseTo(9400, 6)
    expect(r.total).toBeCloseTo(26000, 6)
  })

  it('med sambons privata köp och en extraordinär kostnad 50/50', () => {
    // Som ovan, plus 500 kr som Alex lagt ut åt Kim och en soffa för 3 000 kr delad lika.
    const r = settle(hh(), [e(20000, 'me'), e(5000, 'me'), e(1000, 'partner'), e(500, 'me', 'partner'), e(3000, 'me', 'lika')])
    expect(r.net).toBeCloseTo(9400 + 500 + 1500, 6)
  })

  it('50/50 och ”bara jag” betalt av sambon', () => {
    const r = settle(hh(), [e(1000, 'me', 'lika'), e(400, 'partner', 'me')])
    // Kim bär 500 av Alex köp, Alex bär hela 400 som Kim betalade.
    expect(r.net).toBeCloseTo(100, 6)
  })
})

describe('dina transaktioner i det gemensamma', () => {
  const base = () => {
    const d = seedData(new Date(2026, 10, 24))
    d.household = hh({ start: '2026-11-01', autoCats: ['liv'] })
    return d
  }

  it('delas via kategori från startdatum, och kan tas bort utan att försvinna privat', () => {
    const d = base()
    const ci = catIndex(d.categories)
    const nov = entries(d, ci, '2026-11')
    const ica = nov.find((x) => x.txId && d.transactions.find((t) => t.id === x.txId)?.categoryId === 'liv')!
    expect(ica).toBeTruthy()
    expect(entries(d, ci, '2026-10').some((x) => x.txId)).toBe(false)
    const n = d.transactions.length
    removeEntries(d, [ica.key])
    expect(entries(d, ci, '2026-11').some((x) => x.key === ica.key)).toBe(false)
    expect(d.transactions.length).toBe(n)
    // Delas den igen följer den kategoriregeln, inte ”tillagd för hand”.
    shareTx(d, [ica.txId!], true, ci)
    expect(entries(d, ci, '2026-11').find((x) => x.key === ica.key)?.auto).toBe(true)
  })

  it('kan läggas till för hand och få egen fördelning', () => {
    const d = base()
    const ci = catIndex(d.categories)
    const rest = d.transactions.find((t) => t.categoryId === 'rest' && t.date.startsWith('2026-11'))!
    shareTx(d, [rest.id], true, ci, 'lika')
    const row = entries(d, ci, '2026-11').find((x) => x.txId === rest.id)!
    expect(row.split).toBe('lika')
    setEntrySplit(d, row.key, 'partner')
    expect(entries(d, ci, '2026-11').find((x) => x.txId === rest.id)!.split).toBe('partner')
  })

  it('sambons poster syns inte bland dina transaktioner, och raderade transaktioner lämnar inga länkar', () => {
    const d = base()
    d.household!.items.push({ id: 'j1', date: '2026-11-03', description: 'Coop', amount: -500, paidBy: 'partner', split: 'inkomst', categoryId: 'liv' })
    expect(d.transactions.some((t) => t.description === 'Coop' && t.amount === -500)).toBe(false)
    const t = d.transactions.find((x) => x.date.startsWith('2026-11'))!
    shareTx(d, [t.id], true, catIndex(d.categories))
    removeTransactions(d, [t.id])
    expect(d.household!.links[t.id]).toBeUndefined()
  })
})

describe('gemensam analys', () => {
  it('visar totalen eller vars och ens del, och hoppar över rader personen inte bär', () => {
    const h = hh()
    const list = [e(1000, 'me'), e(400, 'partner', 'lika'), e(300, 'me', 'me')]
    expect(analysisTx(h, list, 'all').map((t) => t.amount)).toEqual([-1000, -400, -300])
    // Kim bär 40 % efter inkomst, halva 50/50-köpet och inget av det som bara är Alex.
    expect(analysisTx(h, list, 'partner').map((t) => Math.round(t.amount))).toEqual([-400, -200])
    expect(analysisTx(h, list, 'me').reduce((s, t) => s + t.amount, 0)).toBeCloseTo(-(600 + 200 + 300), 6)
  })
})
