/** Kontraktet mellan main-processen och gränssnittet (window.saldo). */
import type { ReadResult } from './minpension'
import type { EbApplication, EbBalance, EbBank, EbConnectRequest, EbResult, EbSession, EbTransaction } from './enablebanking'

export interface PickedFile {
  name: string
  data: ArrayBuffer
}

export interface KeyFileInfo {
  fileName: string
  importedAt: string
  /** Applikations-id ur filnamnet (Enable Banking döper filen efter id:t), annars null. */
  appId: string | null
}

export interface SaldoBridge {
  platform: string
  /** Läser sparad appdata (krypterad med safeStorage när det finns). */
  loadState(): Promise<string | null>
  saveState(json: string): Promise<void>
  /** Väljer och lagrar Enable Banking-nyckeln (.pem) i nyckelringen. */
  importKeyFile(): Promise<KeyFileInfo | null>
  /** Öppnar minPension i ett eget fönster med tillfällig session. Användaren loggar in själv med BankID. */
  openMinPension(): Promise<void>
  /** Läser av sidan som visas i minPension-fönstret. */
  readMinPension(): Promise<ReadResult | { error: string }>
  closeMinPension(): Promise<void>
  /** Sparar avläsningen till fil för felsökning (innehåller personuppgifter). */
  saveMinPensionDebug(): Promise<string | null>
  /** 'found' skickas automatiskt när pensionsbelopp syns i fönstret (payload är ReadResult). */
  onMinPension(cb: (event: 'navigated' | 'closed' | 'found', payload?: unknown) => void): () => void
  /** Enable Banking. Nyckeln används bara i main-processen. */
  eb: {
    application(appId: string): Promise<EbResult<EbApplication>>
    banks(appId: string, country: string): Promise<EbResult<EbBank[]>>
    connect(req: EbConnectRequest): Promise<EbResult<EbSession>>
    balances(appId: string, uid: string): Promise<EbResult<EbBalance[]>>
    transactions(appId: string, uid: string, dateFrom: string, longest: boolean): Promise<EbResult<EbTransaction[]>>
    deleteSession(appId: string, sessionId: string): Promise<EbResult<unknown>>
  }
  promptTouchId(reason: string): Promise<boolean>
  saveFile(defaultName: string, content: string): Promise<string | null>
  pickFile(extensions: string[]): Promise<PickedFile | null>
  systemTheme(): Promise<'light' | 'dark'>
  onSystemTheme(cb: (t: 'light' | 'dark') => void): () => void
}
