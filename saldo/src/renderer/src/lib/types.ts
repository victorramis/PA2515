export type CategoryType = 'utgift' | 'inkomst' | 'överföring'
export type CatSource = 'manual' | 'rule' | 'learned' | 'ai'
export type IconKey = 'home' | 'cart' | 'car' | 'play' | 'heart' | 'plane' | 'arrows' | 'coin' | 'bag' | 'dots'

export interface Category {
  id: string
  name: string
  parentId: string | null
  color: number // index i diagrampaletten 0–9; underkategorier ärver huvudkategorins färg
  icon: IconKey
  type: CategoryType
  excluded: boolean // ”räknas inte som utgift”
}

export interface Suggestion {
  categoryId: string
  pct: number
  why: string
}

export interface Transaction {
  id: string
  date: string // ISO 2026-11-24
  description: string
  raw: string // banktext
  accountId: string
  amount: number // negativt = utflöde
  categoryId: string | null
  source: CatSource | null
  ruleId?: string
  aiConfidence?: number
  suggestions?: Suggestion[]
  context?: string
  note?: string
  importId?: string
  /** Bankens id för transaktionen (Enable Banking entry_reference), för att undvika dubbletter vid synk. */
  extId?: string
  skipped?: boolean // ”Hoppa över” i Att granska
  /** Kvitton och andra bilagor. Filerna ligger krypterade hos main; här finns bara uppgifter om dem. */
  attachments?: Attachment[]
}

export interface Attachment {
  id: string // uuid, filens namn hos main
  name: string
  mime: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp'
  size: number
  addedAt: string
}

/** Ett värde vid ett datum (lån, tillgångar, bostaden). */
export interface ValuePoint {
  date: string
  value: number
}

export type LoanKind = 'bolån' | 'billån' | 'studielån' | 'privatlån' | 'annat'
export interface Loan {
  id: string
  name: string
  lender: string
  kind: LoanKind
  /** Kvar att betala, i kronor. */
  balance: number
  /** Nominell årsränta i procent, t.ex. 3,05. */
  rate: number
  /** Amortering per månad, i kronor. */
  amortization: number
  /** Räntan är bunden till och med detta datum (saknas = rörlig). */
  fixedUntil?: string
  /** Tidigare saldon (det senaste är balance). */
  history: ValuePoint[]
  updatedAt: string
}

/** Bostaden, för belåningsgrad och nettoförmögenhet. */
export interface Property {
  name: string
  value: number
  history: ValuePoint[]
  updatedAt: string
}

export interface AlertSettings {
  bigPurchase: boolean
  duplicates: boolean
  prices: boolean
  pace: boolean
  loans: boolean
  income: boolean
}

/** merchant: samma handlare enligt merchantId (”Alla liknande”). */
export type RuleKind = 'contains' | 'startsWith' | 'equals' | 'merchant'

export interface Rule {
  id: string
  categoryId: string
  kind: RuleKind
  value: string
  accountId: string | null
  createdAt: string
  /** Visningsnamn för merchant-regler, t.ex. ”ICA Kvantum Vallentuna”. */
  label?: string
}

export type AccountKind = 'bank' | 'card' | 'manual' | 'csv'

export interface Account {
  id: string
  name: string
  bank: string
  logo: string
  logoBg: string
  kind: AccountKind
  meta: string
  openingBalance: number
  /** Manuella konton: saldo du anger själv. */
  manualBalance?: number
  updatedAt: string // senaste synk/import/uppdatering, ISO med tid
  consentUntil?: string
  profileId?: string
  /** Kopplat via Enable Banking: session, kontots uid i sessionen och ett id som håller över sessioner. */
  eb?: { sessionId: string; uid: string; aspsp: string; country: string; key: string }
  /** Senaste fel vid synk, t.ex. utgånget samtycke. */
  syncError?: string
}

export interface ColumnMapping {
  date: number
  description: number
  amount: number
  balance: number | null
  /** Ordning i datum som 03/04/2026: dag först (dmy, svenskt) eller månad först (mdy, t.ex. Amex CSV). */
  dateOrder?: 'dmy' | 'mdy'
}

export interface ImportProfile {
  id: string
  name: string
  format: 'csv' | 'xlsx' | 'pdf'
  delimiter?: string
  signPlus: boolean // köp som plus i filen
  accountId: string
  headerMatch: string[] // rubriker som känns igen
  mapping: ColumnMapping
  lastUsed?: string
  lastRows?: number
  /** Profil för den gemensamma ekonomin: filen är betald av den här personen (accountId används inte). */
  sharedPayer?: 'me' | 'partner'
}

export interface ImportRecord {
  id: string
  fileName: string
  accountId: string
  at: string
  txIds: string[]
  duplicates: number
}

export type PensionKind = 'Allmän' | 'Tjänste' | 'Privat'

export interface PensionItem {
  id: string
  name: string
  sub: string
  company: string
  kind: PensionKind
  color: string
}

export interface PensionSnapshot {
  fetchedAt: string // 2026-11-24 06:31
  values: Record<string, { value: number; valueDate: string }>
}

export interface PrivateAsset {
  id: string
  name: string
  value: number
  sub: string
  color: string
  /** Tidigare värden, för nettoförmögenheten över tid. */
  history?: ValuePoint[]
}

export interface Settings {
  /** Dölj överföringar mellan egna konton i transaktionslistorna. */
  hideTransfers?: boolean
  birthYear: number
  municipality: string
  taxRate: number
  churchFee: number
  church: boolean
  stateTaxThreshold: number
  dataMode: 'bank' | 'csv'
  ai: boolean
  learn: boolean
  rules: boolean
  touchId: boolean
  hideOnStart: boolean
  lockAfter: string
  syncEvery: string
  consentReminder: number
  backup: string
  keepBackups: string
  csvReminder: string
  watchFolder: string
  key?: { fileName: string; importedAt: string; appId: string; redirectUrl?: string; environment?: string; active?: boolean; appName?: string }
  /** Har användaren ett holdingbolag? Av: bolaget döljs och räknas inte med. Saknas: på om bolagsdata finns. */
  holding?: boolean
  /** Claude-chatten. Saknas = avstängd. */
  assistant?: AssistantSettings
  /** Varningar i appen. Saknas = alla på. */
  alerts?: AlertSettings
}

export interface AssistantSettings {
  enabled: boolean
  model: import('../../../shared/claude').ClaudeModel
  /** Får Claude söka på webben (regler, skatter, räntor)? Sökfrågorna skickas till en sökmotor. */
  webSearch: boolean
  /** Ersätt era namn i den gemensamma ekonomin med ”Du” och ”Sambon”. */
  anonymize: boolean
}

export interface AppData {
  version: 1
  seededAt: string
  accounts: Account[]
  categories: Category[]
  transactions: Transaction[]
  rules: Rule[]
  learned: Record<string, string> // normaliserad handlare → kategori
  profiles: ImportProfile[]
  imports: ImportRecord[]
  pensions: PensionItem[]
  snapshots: PensionSnapshot[]
  privateAssets: PrivateAsset[]
  scenarios: Record<string, import('./pension-sim').Scenario>
  settings: Settings
  /** Banktransaktioner (extId) som användaren tagit bort: hämtas inte igen vid synk. */
  removedExt?: string[]
  /** Gemensam ekonomi med sambo (saknas tills den startats). */
  household?: import('./household').Household
  /** Lån och skulder. */
  loans?: Loan[]
  property?: Property
  /** Handlare (nyckel från recurringKey) som inte ska räknas som återkommande. */
  recurringIgnore?: string[]
  /** Varningar som användaren har stängt. */
  dismissedAlerts?: string[]
}
