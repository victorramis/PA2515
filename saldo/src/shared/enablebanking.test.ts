import { describe, expect, it } from 'vitest'
import { accountName, accountNumber, consentDays, mapTransaction, pickBalance } from './enablebanking'

describe('översättning från Enable Banking', () => {
  it('köp blir negativt och får mottagarens namn', () => {
    const t = mapTransaction({ entry_reference: '5561990681', transaction_amount: { amount: '642.30', currency: 'SEK' }, credit_debit_indicator: 'DBIT', status: 'BOOK', booking_date: '2026-11-23', creditor: { name: 'ICA KVANTUM VALLENTUNA' }, remittance_information: ['ICA KVANTUM VALLENTUNA SE'] })
    expect(t).toEqual({ extId: '5561990681', date: '2026-11-23', amount: -642.3, description: 'ICA KVANTUM VALLENTUNA', raw: 'ICA KVANTUM VALLENTUNA SE', pending: false })
  })
  it('lön blir positiv med avsändarens namn', () => {
    const t = mapTransaction({ transaction_amount: { amount: '48900.00', currency: 'SEK' }, credit_debit_indicator: 'CRDT', booking_date: '2026-11-24', debtor: { name: 'Allica Bank AB' }, remittance_information: ['LÖN 2611'] })!
    expect(t.amount).toBe(48900)
    expect(t.description).toBe('Allica Bank AB')
    expect(t.extId).toBe('2026-11-24|48900.00|LÖN 2611')
  })
  it('utan motpart används meddelandet, och väntande markeras', () => {
    const t = mapTransaction({ transaction_amount: { amount: '139', currency: 'SEK' }, credit_debit_indicator: 'DBIT', status: 'PDNG', value_date: '2026-11-20', remittance_information: ['SPOTIFY P2F4A1C', 'STOCKHOLM'] })!
    expect(t).toMatchObject({ description: 'SPOTIFY P2F4A1C', raw: 'SPOTIFY P2F4A1C STOCKHOLM', pending: true, amount: -139 })
  })
  it('väljer disponibelt saldo före bokfört', () => {
    expect(pickBalance([{ balance_type: 'CLBD', balance_amount: { amount: '100.00', currency: 'SEK' } }, { balance_type: 'ITAV', balance_amount: { amount: '31842.17', currency: 'SEK' } }])).toBe(31842.17)
  })
  it('kontonamn och nummer', () => {
    expect(accountName({ product: 'Allkonto' }, 'Handelsbanken')).toBe('Handelsbanken Allkonto')
    expect(accountName({ details: 'Handelsbanken Sparkonto' }, 'Handelsbanken')).toBe('Handelsbanken Sparkonto')
    expect(accountNumber({ account_id: { iban: 'SE4550000000058398257466' } })).toBe('SE45 ••• 7466')
  })
  it('samtycke högst 180 dagar och inom bankens gräns', () => {
    expect(consentDays({ name: 'x', country: 'SE', maximum_consent_validity: 15552000 })).toBe(179)
    expect(consentDays({ name: 'x', country: 'SE', maximum_consent_validity: 90 * 86400 })).toBe(89)
  })
})
