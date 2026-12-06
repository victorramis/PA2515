import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import { seedData } from '@/data/seed'
import { catIndex } from './analytics'
import { entries, newHousehold, settle } from './household'
import { isHouseholdWorkbook, parseHouseholdWorkbook, planExcelImport, startAfter } from './household-excel'

/**
 * Ett påhittat underlag i samma form som ett ”Kostnader 2026”-ark: översiktsblad med summor per månad
 * och ett blad per månad med de enskilda köpen. Alex har 60 % av inkomsterna till mars, sedan 50 %.
 */
function workbook(): ArrayBuffer {
  const wb = XLSX.utils.book_new()
  const ov = [
    ['', 'Januari', 'Februari', 'Mars'],
    ['Bolån', 10000, 10000, 10000],
    ['El', 1000, 0, 500],
    ['Totalt boende', 11000, 10000, 10500],
    ['Amex Alex', 2000, 0, 300],
    ['Kims utlägg', 500, 0, 0],
    ['Totalt mat och hushåll', 2500, 0, 300],
    ['Kim privat', 100, 0, 0],
    ['Extraordinärt 50/50', 1500, 0, 0],
    ['Betala', 6500, 4000, 5400],
    [],
    ['Fördelning', 'Fram till mars 2026'],
    ['Inkomst Alex efter skatt', 60000],
    ['Inkomst Kim efter skatt', 40000],
    ['Fördelning', 'Fr. mars 2026'],
    ['Inkomst Alex efter skatt', 60000],
    ['Inkomst Kim efter skatt', 60000]
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(ov), 'Översikt')
  const jan = [
    ['Alex Amex'],
    [new Date(2026, 0, 5), 'ICA Maxi', null, 1200],
    ['01/20/2026', 'Willys', null, 700],
    ['Kims kort/konto', null, null, 500],
    ['Kim privat'],
    [new Date(2025, 11, 30), 'Present', null, 100],
    ['Extraordinärt 50/50'],
    [new Date(2026, 0, 15), 'Soffa', null, 3000]
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(jan, { cellDates: true }), 'Januari')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Alex Amex']]), 'Februari')
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
}

const opts = { fileName: 'Kostnader.xlsx', paidThrough: '2026-02', replace: true, autoCats: ['liv'], today: '2026-04-20', now: '2026-04-20T10:00' }

describe('Excel-underlag för gemensam ekonomi', () => {
  it('känns igen och skiljs från ett kontoutdrag', () => {
    expect(isHouseholdWorkbook(workbook())).toBe(true)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Datum', 'Text', 'Belopp']]), 'Transaktioner')
    expect(isHouseholdWorkbook(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }))).toBe(false)
  })

  it('läser namn, inkomster och köp, och stämmer av mot översiktsbladet', () => {
    const x = parseHouseholdWorkbook(workbook())
    expect([x.myName, x.partnerName, x.year]).toEqual(['Alex', 'Kim', 2026])
    expect(x.months.map((m) => m.month)).toEqual(['2026-01', '2026-02', '2026-03'])
    const jan = x.months[0].items
    expect(jan.find((i) => i.description === 'Willys')?.date).toBe('2026-01-20')
    // Köpet från december hör till januaribladet: flyttas in i månaden med originaldatumet i en anteckning.
    expect(jan.find((i) => i.description === 'Present')).toMatchObject({ date: '2026-01-01', note: 'Köpdatum 2025-12-30', split: 'partner', paidBy: 'me' })
    expect(jan.find((i) => i.description === 'Soffa')).toMatchObject({ split: 'lika', amount: -3000 })
    expect(jan.find((i) => i.description === 'Kims kort/konto')).toMatchObject({ paidBy: 'partner', amount: -500 })
    // Amex-köpen är 1 900 kr men översikten säger 2 000: en justeringsrad tar skillnaden.
    expect(jan.find((i) => i.adjustment)).toMatchObject({ amount: -100, section: 'Amex Alex' })
    // Mars saknar månadsblad: summan från översikten blir en post.
    expect(x.months[2].items.find((i) => i.group === 'amex')).toMatchObject({ amount: -300, adjustment: true })
    expect(startAfter(x)).toBe('2026-04-01')
  })

  it('ger samma belopp att betala som Excel varje månad', () => {
    const d = seedData(new Date(2026, 3, 20))
    delete d.household
    const plan = planExcelImport(d, catIndex(d.categories), parseHouseholdWorkbook(workbook()), opts)
    expect(plan.months.map((m) => m.net)).toEqual([6500, 4000, 5400])
    expect(plan.months.map((m) => m.excelPay)).toEqual([6500, 4000, 5400])
    expect(plan.created).toBe(true)
    expect(plan.household.start).toBe('2026-04-01')
    // Inkomsterna med datum; Alex oförändrade inkomst i mars blir ingen ny rad.
    expect(plan.household.incomes.map((i) => [i.who, i.from, i.amount])).toEqual([
      ['me', '2026-01-01', 60000],
      ['partner', '2026-01-01', 40000],
      ['partner', '2026-03-01', 60000]
    ])
    expect(Object.keys(plan.household.settled)).toEqual(['2026-01', '2026-02'])
    expect(plan.household.settled['2026-01']).toMatchObject({ amount: 6500, via: 'excel' })
  })

  it('rör inte dina privata transaktioner, och dina köp räknas inte dubbelt', () => {
    const d = seedData(new Date(2026, 3, 20))
    const ci = catIndex(d.categories)
    d.household = newHousehold({ myName: 'Alex', partnerName: 'Kim', start: '2026-01-01', myIncome: 60000, partnerIncome: 40000, autoCats: ['liv'] })
    d.household.items.push({ id: 'k1', date: '2026-02-10', description: 'Kims Coop', amount: -400, paidBy: 'partner', split: 'inkomst', categoryId: null })
    const auto = entries(d, ci, '2026-02').filter((e) => e.auto).length
    expect(auto).toBeGreaterThan(0)
    const before = JSON.stringify({ t: d.transactions, a: d.accounts, c: d.categories, h: d.household })

    const plan = planExcelImport(d, ci, parseHouseholdWorkbook(workbook()), opts)
    // Planen ändrar ingenting förrän den används.
    expect(JSON.stringify({ t: d.transactions, a: d.accounts, c: d.categories, h: d.household })).toBe(before)
    expect(plan.existing).toMatchObject({ items: 1, auto: expect.any(Number) })
    expect(plan.start).toEqual({ from: '2026-01-01', to: '2026-04-01' })

    const after = { ...d, household: plan.household }
    // Februari består bara av underlaget: inga automatiskt delade transaktioner och Kims gamla post ersatt.
    const feb = entries(after, ci, '2026-02')
    expect(feb.some((e) => e.txId)).toBe(false)
    expect(feb.some((e) => e.itemId === 'k1')).toBe(false)
    expect(settle(plan.household, feb).net).toBeCloseTo(4000, 2)
    // Från april delas dina transaktioner som vanligt igen.
    expect(entries(after, ci, '2026-04').some((e) => e.auto)).toBe(true)
    expect(after.transactions).toBe(d.transactions)

    // Utan ersätt ligger Kims post kvar.
    const keep = planExcelImport(d, ci, parseHouseholdWorkbook(workbook()), { ...opts, replace: false })
    expect(keep.household.items.some((i) => i.id === 'k1')).toBe(true)
  })
})
