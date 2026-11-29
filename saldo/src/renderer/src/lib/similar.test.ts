import { describe, expect, it } from 'vitest'
import { emptyData } from '@/data/seed'
import { catchUp, catchUpCandidates, countSimilar, propagate, setManual, similarRule, applySimilar } from './actions'
import { autoCategorize, merchantId, ruleLabel } from './categorize'
import type { AppData, Transaction } from './types'

describe('merchantId: samma handlare', () => {
  it.each([
    ['ICA Kvantum Vallentuna', 'ica'],
    ['ICA NARA LINDHOLMEN', 'ica'],
    ['KORTKÖP 241123 ICA KVANTUM', 'ica'],
    ['Willys Arninge', 'willys'],
    ['WILLYS VALLENTUNA', 'willys'],
    ['Circle K Vallentuna', 'circle k'],
    ['Espresso House Täby C', 'espresso house'],
    ['SPOTIFY AB', 'spotify'],
    ['Apple.com/bill', 'apple'],
    ['Restaurang Tranan', 'restaurang tranan'],
    ['TRANAN STOCKHOLM', 'tranan stockholm'],
    ['Vallentuna Bil & Däck', 'vallentuna bil'],
    ['Vallentuna kommun VA', 'vallentuna kommun'],
    ['Swish till 0739 41 22 08', 'swish till 0739 41 22 08'],
    ['Överföring till Enkla sparkontot', 'overforing till enkla sparkontot'],
    ['Klarna * Stadium', 'klarna stadium'],
    ['Paypal *Steam', 'paypal steam'],
    ['PRESSBYRAN 5512', 'pressbyran'],
    ['Pressbyrån Odenplan', 'pressbyran'],
    ['Hälsokostbutiken Täby', 'halsokostbutiken taby'],
    ['HALSOKOSTBUTIKEN TABY', 'halsokostbutiken taby']
  ])('%s → %s', (a, b) => expect(merchantId(a)).toBe(b))
  it('olika Swish-mottagare hålls isär', () => {
    expect(merchantId('Swish till 0739 41 22 08')).not.toBe(merchantId('Swish till 0708 22 31 90'))
  })
})

function data(): AppData {
  const d = emptyData('2026-11-26')
  const tx = (id: string, desc: string, amount: number, extra: Partial<Transaction> = {}): Transaction => ({ id, date: `2026-11-${id.padStart(2, '0')}`, description: desc, raw: desc.toUpperCase(), accountId: 'a', amount, categoryId: null, source: null, ...extra })
  d.transactions = [
    tx('1', 'ICA Kvantum Vallentuna', -642.3),
    tx('2', 'ICA NARA LINDHOLMEN', -120),
    tx('3', 'KORTKÖP 241123 ICA KVANTUM', -88),
    tx('4', 'ICA Kvantum Vallentuna', -300, { categoryId: 'ovrigt', source: 'manual' }), // eget val, rörs inte
    tx('5', 'ICA Maxi', -500, { categoryId: 'rest', source: 'ai', aiConfidence: 52 }), // AI-gissning, skrivs över
    tx('6', 'Willys Arninge', -900),
    tx('7', 'Vallentuna kommun VA', -1137)
  ]
  return d
}

describe('spridning till redan inlästa', () => {
  it('räknar liknande och vilka som saknar säker kategori', () => {
    const d = data()
    expect(countSimilar(d, d.transactions[0])).toEqual({ total: 4, open: 3 })
  })
  it('kategoriserar okategoriserade och AI-gissade från samma handlare, inte egna val', () => {
    const d = data()
    setManual(d, ['1'], 'liv')
    expect(propagate(d, d.transactions[0], 'liv')).toBe(3)
    const by = Object.fromEntries(d.transactions.map((t) => [t.id, [t.categoryId, t.source]]))
    expect(by['2']).toEqual(['liv', 'learned'])
    expect(by['3']).toEqual(['liv', 'learned'])
    expect(by['5']).toEqual(['liv', 'learned'])
    expect(by['4']).toEqual(['ovrigt', 'manual'])
    expect(by['6']).toEqual([null, null])
    expect(by['7']).toEqual([null, null])
  })
  it('framtida transaktioner från handlaren får kategorin', () => {
    const d = data()
    propagate(d, d.transactions[0], 'liv')
    expect(autoCategorize({ description: 'ICA Supermarket Täby', raw: 'ICA SUPERMARKET', accountId: 'a', amount: -50 }, d)).toMatchObject({ categoryId: 'liv', source: 'learned' })
  })
  it('regeln för ”Alla liknande” träffar samma handlare', () => {
    const d = data()
    const r = similarRule(d.transactions[0], 'liv')
    expect(ruleLabel(r)).toBe('Handlaren är ”ICA Kvantum Vallentuna”')
    expect(applySimilar(d, d.transactions[0], 'liv').changed).toBe(4) // 1, 2, 3, 5 – inte det manuella
  })
  it('”Använd tidigare val” tar igen backloggen från manuella val', () => {
    const d = data()
    d.transactions.push({ id: '8', date: '2026-11-08', description: 'Willys Täby', raw: '', accountId: 'a', amount: -200, categoryId: 'liv', source: 'manual' })
    expect(catchUpCandidates(d).map((x) => x.id).sort()).toEqual(['1', '2', '3', '5', '6'])
    expect(catchUp(d)).toBe(5)
    expect(d.transactions.find((t) => t.id === '1')!.categoryId).toBe('ovrigt') // senaste manuella valet för ICA
    expect(d.transactions.find((t) => t.id === '6')!.categoryId).toBe('liv')
    expect(d.transactions.find((t) => t.id === '7')!.categoryId).toBeNull()
  })
})

describe('removeTransactions', () => {
  it('tar bort, uppdaterar importer och minns banktransaktioner', async () => {
    const { removeTransactions } = await import('./actions')
    const { seedData } = await import('@/data/seed')
    const d = seedData()
    const [a, b, c] = d.transactions
    a.extId = 'bank-1'
    d.imports.push({ id: 'imp1', fileName: 'x.csv', accountId: b.accountId, at: '2026-11-01T10:00', txIds: [b.id], duplicates: 0 })
    d.imports.push({ id: 'imp2', fileName: 'y.csv', accountId: c.accountId, at: '2026-11-01T10:00', txIds: [c.id, 'finns-kvar'], duplicates: 0 })
    const before = d.transactions.length
    expect(removeTransactions(d, [a.id, b.id, c.id])).toBe(3)
    expect(d.transactions.length).toBe(before - 3)
    expect(d.removedExt).toEqual(['bank-1'])
    expect(d.imports.find((i) => i.id === 'imp1')).toBeUndefined()
    expect(d.imports.find((i) => i.id === 'imp2')!.txIds).toEqual(['finns-kvar'])
  })
})

describe('removeAccount', () => {
  it('tar bort kontot med transaktioner, importer, regler och profiler', async () => {
    const { removeAccount, accountFootprint } = await import('./actions')
    const { seedData } = await import('@/data/seed')
    const d = seedData()
    const acc = d.accounts.find((a) => d.profiles.some((p) => p.accountId === a.id))!
    const f = accountFootprint(d, acc.id)
    expect(f.transactions).toBeGreaterThan(0)
    const n = d.transactions.length
    acc.eb = { sessionId: 's1', uid: 'u', aspsp: 'X', country: 'SE', key: 'k' }
    expect(removeAccount(d, acc.id)).toEqual({ sessionId: 's1' })
    expect(d.accounts.some((a) => a.id === acc.id)).toBe(false)
    expect(d.transactions.length).toBe(n - f.transactions)
    expect(d.profiles.some((p) => p.accountId === acc.id)).toBe(false)
    expect(d.imports.some((i) => i.accountId === acc.id)).toBe(false)
  })
  it('behåller sessionen när ett annat konto använder den', async () => {
    const { removeAccount } = await import('./actions')
    const { seedData } = await import('@/data/seed')
    const d = seedData()
    const [a, b] = d.accounts
    a.eb = b.eb = { sessionId: 's1', uid: 'u', aspsp: 'X', country: 'SE', key: 'k' }
    expect(removeAccount(d, a.id).sessionId).toBeNull()
  })
})
