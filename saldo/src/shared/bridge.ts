/** Kontraktet mellan main-processen och gränssnittet (window.saldo). */
import type { ReadResult } from './minpension'
import type { ClaudeEvent, ClaudeKeyStatus, ClaudeTurnRequest, ClaudeTurnResult } from './claude'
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

export interface ProfileInfo {
  id: string
  name: string
  color: string
  /** Demoanvändare med påhittad exempeldata, för att visa Saldo. */
  demo?: boolean
  createdAt: string
  lastOpened?: string
}

export interface ProfileList {
  profiles: ProfileInfo[]
  last: string | null
}

export interface SaldoBridge {
  platform: string
  /** Användare. Varje användare har egen krypterad data och egen banknyckel. */
  profiles: {
    list(): Promise<ProfileList>
    create(name: string, demo?: boolean): Promise<ProfileInfo>
    rename(id: string, name: string): Promise<ProfileList>
    remove(id: string): Promise<ProfileList>
    /** Gör användaren aktiv och returnerar dess sparade data (null om ny). */
    open(id: string): Promise<string | null>
  }
  /** Sparar den aktiva användarens data (krypterad med safeStorage när det finns). */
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
  /** Claude-chatten. API-nyckeln lagras krypterad och används bara i main-processen. */
  claude: {
    keyStatus(): Promise<ClaudeKeyStatus>
    setKey(key: string): Promise<{ ok: true; status: ClaudeKeyStatus } | { ok: false; error: string }>
    removeKey(): Promise<ClaudeKeyStatus>
    turn(req: ClaudeTurnRequest): Promise<ClaudeTurnResult>
    abort(id: string): Promise<void>
    onEvent(cb: (ev: ClaudeEvent) => void): () => void
  }
  /**
   * Ber om Touch ID. Utan Touch ID (annan dator, locket stängt) godkänns det direkt, utom med strict:
   * då nekas det, så att ett lås inte kan öppnas utan fingeravtryck.
   */
  promptTouchId(reason: string, strict?: boolean): Promise<boolean>
  /** Går Touch ID att använda just nu? */
  canTouchId(): Promise<boolean>
  saveFile(defaultName: string, content: string): Promise<string | null>
  pickFile(extensions: string[]): Promise<PickedFile | null>
  systemTheme(): Promise<'light' | 'dark'>
  onSystemTheme(cb: (t: 'light' | 'dark') => void): () => void
}
