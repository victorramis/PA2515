/**
 * Enable Banking (PSD2, kontoinformation). Typer och ren översättning till Saldos format.
 * Själva anropen och JWT-signeringen sker i main-processen (src/main/enablebanking.ts),
 * så att den privata nyckeln aldrig lämnar den.
 * Källa: https://enablebanking.com/docs/api/reference/
 */

export type EbResult<T> = { ok: true; data: T } | { ok: false; error: string; status?: number; code?: string }

export interface EbApplication {
  name: string
  kid: string
  environment: string // SANDBOX | PRODUCTION
  redirect_urls: string[]
  active: boolean
  countries: string[]
}

export interface EbBank {
  name: string
  country: string
  logo?: string
  psu_types?: string[]
  maximum_consent_validity?: number // sekunder
  beta?: boolean
}

interface AccountIdentification {
  iban?: string
  other?: { identification?: string; scheme_name?: string }
}

export interface EbAccount {
  uid?: string
  account_id?: AccountIdentification
  all_account_ids?: { identification?: string; scheme_name?: string }[]
  name?: string
  details?: string
  product?: string
  currency?: string
  cash_account_type?: string
  identification_hash?: string
}

export interface EbSession {
  session_id: string
  accounts: EbAccount[]
  aspsp: { name: string; country: string }
  access: { valid_until: string }
}

export interface EbBalance {
  name?: string
  balance_amount: { amount: string; currency: string }
  balance_type: string
  reference_date?: string
}

export interface EbTransaction {
  entry_reference?: string
  transaction_id?: string
  transaction_amount: { amount: string; currency: string }
  credit_debit_indicator?: 'CRDT' | 'DBIT'
  status?: string // BOOK | PDNG | …
  booking_date?: string
  value_date?: string
  transaction_date?: string
  creditor?: { name?: string }
  debtor?: { name?: string }
  remittance_information?: string[]
  bank_transaction_code?: { description?: string }
  merchant_category_code?: string
}

export interface EbConnectRequest {
  appId: string
  bank: string
  country: string
  psuType: 'personal' | 'business'
  redirectUrl: string
  validDays: number
}

/** Kontonummer att visa: IBAN eller BBAN, maskerat i mitten. */
export function accountNumber(a: EbAccount): string {
  const id = a.account_id?.iban ?? a.account_id?.other?.identification ?? a.all_account_ids?.[0]?.identification ?? ''
  if (id.length <= 8) return id
  return `${id.slice(0, 4)} ••• ${id.slice(-4)}`
}

/** Kontots namn: bankens produktnamn eller beskrivning, annars typ. */
export function accountName(a: EbAccount, bank: string): string {
  const label = a.details || a.product || (a.cash_account_type === 'SVGS' ? 'Sparkonto' : a.cash_account_type === 'CARD' ? 'Kort' : 'Konto')
  return label.toLowerCase().startsWith(bank.toLowerCase()) ? label : `${bank} ${label}`
}

/** Ett stabilt id för kontot över sessioner (för att känna igen det vid förnyelse). */
export function accountKey(a: EbAccount): string {
  return a.identification_hash ?? a.account_id?.iban ?? a.account_id?.other?.identification ?? a.uid ?? ''
}

/** Saldot att visa: disponibelt i första hand, annars bokfört. */
export function pickBalance(list: EbBalance[]): number | null {
  const order = ['ITAV', 'CLAV', 'XPCD', 'ITBD', 'CLBD', 'VALU', 'OPAV', 'OPBD', 'PRCD', 'FWAV', 'INFO', 'OTHR']
  const sorted = [...list].sort((a, b) => order.indexOf(a.balance_type) - order.indexOf(b.balance_type))
  const v = sorted[0] ? Number(sorted[0].balance_amount.amount) : NaN
  return Number.isFinite(v) ? v : null
}

export interface MappedTransaction {
  extId: string
  date: string
  amount: number
  description: string
  raw: string
  pending: boolean
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim()

/** Översätter en banktransaktion: belopp med tecken, datum, läsbar beskrivning och originaltext. */
export function mapTransaction(t: EbTransaction): MappedTransaction | null {
  const abs = Math.abs(Number(t.transaction_amount?.amount))
  if (!Number.isFinite(abs)) return null
  // Beloppet anges utan tecken; riktningen står i credit_debit_indicator. Saknas den räknas tecknet i beloppet.
  const raw0 = Number(t.transaction_amount.amount)
  const amount = t.credit_debit_indicator === 'DBIT' ? -abs : t.credit_debit_indicator === 'CRDT' ? abs : raw0
  const date = t.booking_date ?? t.value_date ?? t.transaction_date
  if (!date) return null
  const info = (t.remittance_information ?? []).map(clean).filter(Boolean)
  const party = clean((amount < 0 ? t.creditor?.name : t.debtor?.name) ?? '')
  const raw = info.join(' ') || party || clean(t.bank_transaction_code?.description ?? '') || 'Transaktion'
  const description = party || info[0] || raw
  const extId = t.entry_reference || t.transaction_id || `${date}|${amount.toFixed(2)}|${raw}`
  return { extId, date: date.slice(0, 10), amount: Math.round(amount * 100) / 100, description, raw, pending: t.status === 'PDNG' }
}

/** Längsta tillåtna samtycke för banken, högst 180 dagar. */
export function consentDays(bank: EbBank | undefined): number {
  const max = bank?.maximum_consent_validity ? Math.floor(bank.maximum_consent_validity / 86400) : 180
  return Math.max(1, Math.min(180, max) - 1)
}
