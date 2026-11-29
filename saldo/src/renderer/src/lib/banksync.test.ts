import { beforeEach, describe, expect, it } from 'vitest'
import { emptyData } from '@/data/seed'
import { accountBalance } from './analytics'
import { connectBank, syncAll } from './banksync'
import type { AppData } from './types'

/** Låtsasbank i stället för window.saldo.eb. */
function fakeBank() {
  const txs = [
    { entry_reference: 'e1', transaction_amount: { amount: '642.30', currency: 'SEK' }, credit_debit_indicator: 'DBIT', status: 'BOOK', booking_date: '2026-11-23', creditor: { name: 'ICA Kvantum Vallentuna' } },
    { entry_reference: 'e2', transaction_amount: { amount: '48900', currency: 'SEK' }, credit_debit_indicator: 'CRDT', status: 'BOOK', booking_date: '2026-11-24', debtor: { name: 'Lön Allica Bank' } },
    { entry_reference: 'e3', transaction_amount: { amount: '139', currency: 'SEK' }, credit_debit_indicator: 'DBIT', status: 'PDNG', booking_date: '2026-11-25', remittance_information: ['Spotify'] }
  ]
  let sessions = 0
  const state = { balance: '31842.17', txs, calls: [] as string[] }
  const eb = {
    application: async () => ({ ok: true, data: {} }),
    banks: async () => ({ ok: true, data: [] }),
    connect: async () => ({
      ok: true,
      data: { session_id: `s${++sessions}`, aspsp: { name: 'Handelsbanken', country: 'SE' }, access: { valid_until: '2027-05-26T00:00:00Z' }, accounts: [{ uid: `u${sessions}`, product: 'Allkonto', account_id: { iban: 'SE4560000000000123456789' }, identification_hash: 'hash-1', currency: 'SEK' }] }
    }),
    balances: async () => ({ ok: true, data: [{ balance_type: 'ITAV', balance_amount: { amount: state.balance, currency: 'SEK' } }] }),
    transactions: async (_a: string, uid: string, from: string) => (state.calls.push(`${uid} ${from}`), { ok: true, data: state.txs }),
    deleteSession: async () => ({ ok: true, data: {} })
  }
  ;(globalThis as unknown as { window: unknown }).window = { saldo: { eb } }
  return state
}

describe('bankkoppling och synk', () => {
  let d: AppData
  const get = () => d
  const update = (fn: (x: AppData) => void) => {
    const n = structuredClone(d)
    fn(n)
    d = n
  }
  beforeEach(() => {
    d = emptyData('2026-11-26')
    d.settings.key = { fileName: 'x.pem', importedAt: '2026-11-26', appId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', redirectUrl: 'https://localhost/saldo-callback' }
  })

  it('kopplar banken, hämtar bokförda transaktioner och sätter saldot', async () => {
    const bank = fakeBank()
    const r = await connectBank(get, update, { name: 'Handelsbanken', country: 'SE' })
    expect(r.ok).toBe(true)
    expect(d.accounts).toHaveLength(1)
    const a = d.accounts[0]
    expect(a).toMatchObject({ name: 'Handelsbanken Allkonto', kind: 'bank', consentUntil: '2027-05-26', meta: 'SE45 ••• 6789' })
    expect(d.transactions.map((t) => t.amount).sort()).toEqual([-642.3, 48900])
    expect(accountBalance(a, d.transactions)).toBeCloseTo(31842.17, 2)
    expect(d.transactions.find((t) => t.amount === -642.3)!.categoryId).toBe('liv') // regeln för ICA
    expect(bank.calls[0]).toMatch(/^u1 \d{4}-\d{2}-\d{2}$/)
  })

  it('ny synk lägger inte till dubbletter men tar med nya, och saldot följer banken', async () => {
    const bank = fakeBank()
    await connectBank(get, update, { name: 'Handelsbanken', country: 'SE' })
    bank.txs.push({ entry_reference: 'e4', transaction_amount: { amount: '1106.85', currency: 'SEK' }, credit_debit_indicator: 'DBIT', status: 'BOOK', booking_date: '2026-11-26', creditor: { name: 'Willys Arninge' } })
    bank.balance = '30735.32'
    const s = await syncAll(get, update)
    expect(s).toMatchObject({ accounts: 1, added: 1, errors: [] })
    expect(d.transactions).toHaveLength(3)
    expect(accountBalance(d.accounts[0], d.transactions)).toBeCloseTo(30735.32, 2)
    expect(bank.calls[1]).toBe('u1 2026-11-17') // från senaste transaktionen minus en vecka
  })

  it('förnyelse återanvänder kontot med ny session', async () => {
    fakeBank()
    await connectBank(get, update, { name: 'Handelsbanken', country: 'SE' })
    const r = await connectBank(get, update, { name: 'Handelsbanken', country: 'SE' })
    expect(r.ok && r.renewed).toBe(1)
    expect(d.accounts).toHaveLength(1)
    expect(d.accounts[0].eb).toMatchObject({ sessionId: 's2', uid: 'u2' })
    expect(d.transactions).toHaveLength(2)
  })
})
