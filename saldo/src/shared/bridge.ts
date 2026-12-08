/** Kontraktet mellan main-processen och gränssnittet (window.saldo). */
import type { ReadResult } from './minpension'
import type { ClaudeEvent, ClaudeKeyStatus, ClaudeTurnRequest, ClaudeTurnResult } from './claude'
import type { EbApplication, EbBalance, EbBank, EbConnectRequest, EbResult, EbSession, EbTransaction } from './enablebanking'

export interface PickedFile {
  name: string
  data: ArrayBuffer
}

export interface AttachmentInfo {
  id: string
  name: string
  mime: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp'
  size: number
  addedAt: string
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
  /** Användaren skyddas med Touch ID. */
  protected?: boolean
}

/** Resultatet när en användare öppnas eller låses upp. data är null om användaren är ny eller låst. */
export interface OpenResult {
  data: string | null
  locked: boolean
  privateLocked: boolean
  /** Datafilen kunde inte läsas (unreadable) eller nyckelringen saknas (unavailable). Inget skrivs över. */
  error?: 'unreadable' | 'unavailable'
  message?: string
}

export type UnlockResult = ({ ok: true } & Pick<OpenResult, 'data' | 'error' | 'message'>) | { ok: false; reason: 'denied' | 'unavailable' | 'throttled' }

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
    /** Gör användaren aktiv. Med Touch ID-lås returneras ingen data förrän auth.unlock() godkänts. */
    open(id: string): Promise<OpenResult>
  }
  /** Låset avgörs i main-processen. */
  auth: {
    lock(reason?: 'user' | 'idle'): Promise<boolean>
    /** Main ber om Touch ID och returnerar datan om det godkänns. */
    unlock(): Promise<UnlockResult>
    lockPrivate(): Promise<boolean>
    unlockPrivate(): Promise<'ok' | 'denied' | 'unavailable'>
    /** Main har låst (inaktivitet, skärmlås, viloläge): gränssnittet ska släppa datan. */
    onLocked(cb: (reason: string) => void): () => void
    /** Att stänga av eller förlänga låset nekades (Touch ID krävdes). */
    onPolicyKept(cb: (p: { requireAuth: boolean; lockAfterMin: number }) => void): () => void
  }
  /** Sparar den aktiva användarens data (AES-256-GCM, nyckeln skyddas av macOS nyckelring). */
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
  /** Går Touch ID att använda just nu? */
  canTouchId(): Promise<boolean>
  saveFile(defaultName: string, content: string): Promise<string | null>
  pickFile(extensions: string[]): Promise<PickedFile | null>
  /** Bilagor (kvitton). Filerna lagras krypterade hos main; main visar fildialogerna själv. */
  attachments: {
    add(): Promise<AttachmentInfo | null>
    read(id: string): Promise<{ mime: AttachmentInfo['mime']; data: ArrayBuffer }>
    /** Sparar en okrypterad kopia där användaren väljer (Touch ID om låset är på). */
    save(id: string, name: string): Promise<string | null>
    /** Tar bort filer som inte finns i keep. */
    prune(keep: string[]): Promise<number>
  }
  /** Skriver ut sidan som visas (månadsrapporten) till PDF där användaren väljer. */
  saveReportPdf(defaultName: string): Promise<string | null>
  systemTheme(): Promise<'light' | 'dark'>
  /** Windows: titelradens knappar följer appens tema. */
  windowTheme(t: 'light' | 'dark'): Promise<void>
  onSystemTheme(cb: (t: 'light' | 'dark') => void): () => void
}
