import { describe, expect, it } from 'vitest'
import { seedData } from '@/data/seed'
import { catIndex } from './analytics'
import { removeTransactions } from './actions'
import { entries, incomeShares, newHousehold, removeEntries, settle, setEntrySplit, shareTx, type Entry, type Household } from './household'

const hh = (over: Partial<Household> = {}): Household => ({ ...newHousehold({ myName: 'Victor', partnerName: 'Jenny', start: '2026-01-01', myIncome: 94620, partnerIncome: 54403, autoCats: [] }), ...over })
const e = (amount: number, paidBy: Entry['paidBy'], split: Entry['split'] = 'inkomst', date = '2026-11-15'): Entry => ({ key: String(Math.random()), date, description: 'x', amount: -amount, paidBy, split, categoryId: null })

describe('fördelning efter inkomst', () => {
  it('ny lön gäller från angivet datum', () => {
    const h = hh()
    h.incomes.push({ id: 'n', who: 'partner', from: '2026-06-15', amount: 60000 })
    expect(incomeShares(h, '2026-06-14').partner).toBeCloseTo(54403 / (94620 + 54403), 6)
    expect(incomeShares(h, '2026-06-15').partner).toBeCloseTo(60000 / (94620 + 60000), 6)
  })

  it('räknar november 2026 som Excel-filen: 16 085 kr', () => {
    // Boende 33 306 och mat 9 414,60 + 3 112 betalt av Victor, 1 018 betalt av Jenny.
    const r = settle(hh(), [e(33306, 'me'), e(9414.6 + 3112, 'me'), e(1018, 'partner')])
    expect(r.net).toBeCloseTo(16085.49, 1)
    expect(r.total).toBeCloseTo(46850.6, 1)
  })

  it('räknar oktober med ”Jenny privat”: 20 289 kr', () => {
    const r = settle(hh(), [e(31770, 'me'), e(11046.255 + 967, 'me'), e(824, 'partner'), e(3800, 'me'), e(3441.285, 'me', 'partner')])
    expect(r.net).toBeCloseTo(20289.05, 1)
  })

  it('50/50 och ”bara jag” betalt av sambon', () => {
    const r = settle(hh(), [e(1000, 'me', 'lika'), e(400, 'partner', 'me')])
    // Jenny bär 500 av Victors köp, Victor bär hela 400 som Jenny betalade.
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
