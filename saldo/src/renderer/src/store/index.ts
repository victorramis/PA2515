import { create } from 'zustand'
import { profileApi } from '@/lib/profiles'
import type { OpenResult, ProfileInfo } from '../../../shared/bridge'
import { toastError } from '@/components/ui/toast'
import { demoHousehold, demoWealth, emptyData, seedData } from '@/data/seed'
import { syncAll, type SyncSummary } from '@/lib/banksync'
import { isoDate, monthKey } from '@/lib/format'
import { syncLinked } from '@/lib/pension-map'
import type { AppData } from '@/lib/types'

export type Theme = 'system' | 'light' | 'dark'

interface UndoEntry {
  label: string
  data: AppData
}

interface State {
  ready: boolean
  /** Alla användare och den som är vald (null = välj användare). */
  profiles: ProfileInfo[]
  profile: ProfileInfo | null
  data: AppData | null // null = första start (Kom igång)
  onboarded: boolean
  theme: Theme
  systemDark: boolean
  hide: boolean
  period: string // ”2026-11”
  locked: boolean
  /** De privata delarna (allt utom den gemensamma ekonomin) är låsta tills Touch ID godkänts. */
  privateLocked: boolean
  undoStack: UndoEntry[]
  paletteOpen: boolean
  /** Introduktionsfilmen: first = efter att en ny användare skapats, manual = startad från startskärmen. */
  intro: null | 'first' | 'manual'
  setIntro: (v: null | 'first' | 'manual') => void
  syncing: string | null // ”Synkar Handelsbanken… 2 av 3 konton”
  lastSync: string
  // actions
  init: () => Promise<void>
  openProfile: (id: string) => Promise<void>
  createProfile: (name: string) => Promise<void>
  /** Öppnar demoanvändaren (skapas med exempeldata om den saknas). */
  openDemo: () => Promise<void>
  renameProfile: (id: string, name: string) => Promise<void>
  removeProfile: (id: string) => Promise<void>
  switchUser: () => Promise<void>
  /** Ändrar data. Med label sparas ett ångra-steg. */
  update: (fn: (d: AppData) => void, label?: string) => void
  undo: () => string | null
  setTheme: (t: Theme) => void
  setSystemDark: (v: boolean) => void
  toggleHide: () => void
  setPeriod: (p: string) => void
  setPalette: (v: boolean) => void
  finishOnboarding: (withExample: boolean, patch?: Partial<AppData['settings']>) => void
  resetData: (mode: 'example' | 'empty') => void
  /** Låser upp (main ber om Touch ID och skickar datan). */
  unlock: () => Promise<'ok' | 'denied' | 'unavailable' | 'throttled'>
  /** Låser: väntande ändringar sparas, sedan släpps datan ur minnet. */
  lock: (reason?: 'user' | 'idle') => Promise<void>
  /** Låser de privata delarna. false om Touch ID inte går att använda (då går låset inte att öppna säkert). */
  lockPrivate: () => Promise<boolean>
  unlockPrivate: () => Promise<'ok' | 'denied' | 'unavailable'>
  /** Synkar banker. Returnerar sammanfattning för riktiga kopplingar, annars null. */
  sync: () => Promise<SyncSummary | null>
}

const UI_KEY = 'saldo-ui-v1'
/** Användare vars privata delar är låsta. Sparas utanför datan så att ångra inte kan låsa upp. */
const PRIVATE_KEY = 'saldo-private-lock-v1'
function privateLocks(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(PRIVATE_KEY) || '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}
function setPrivateLock(id: string, on: boolean) {
  try {
    const list = privateLocks().filter((x) => x !== id)
    localStorage.setItem(PRIVATE_KEY, JSON.stringify(on ? [...list, id] : list))
  } catch {
    /* ignoreras */
  }
}
export const isPrivateLocked = (profileId: string) => privateLocks().includes(profileId)

/** init körs bara en gång (React StrictMode anropar effekter två gånger). */
let initOnce: Promise<void> | null = null
let saveTimer: ReturnType<typeof setTimeout> | null = null
let pending: string | null = null
function persist(data: AppData | null, onboarded: boolean) {
  if (saveTimer) clearTimeout(saveTimer)
  pending = JSON.stringify({ data, onboarded })
  saveTimer = setTimeout(flush, 250)
}
/** Skriver väntande ändringar direkt (innan användarbyte). */
async function flush() {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = null
  const json = pending
  pending = null
  if (json) await profileApi.save(json).catch(() => undefined)
}

function persistUi(s: Pick<State, 'theme' | 'period'>) {
  try {
    localStorage.setItem(UI_KEY, JSON.stringify({ theme: s.theme }))
  } catch {
    /* ignoreras */
  }
}

/** Skapar demoanvändaren med två års påhittad exempeldata. */
async function createDemo(): Promise<string> {
  const p = await profileApi.create('Demo', true)
  await profileApi.open(p.id)
  await profileApi.save(JSON.stringify({ data: seedData(), onboarded: true }))
  return p.id
}

const clone = <T,>(x: T): T => structuredClone(x)

type SetState = (p: Partial<State>) => void

/** Tolkar sparad data och visar användaren. */
function applyOpened(set: SetState, profiles: ProfileInfo[], profile: ProfileInfo | null, raw: string | null, privateLocked: boolean) {
  let data: AppData | null = null
  let onboarded = false
  if (raw) {
    try {
      const p = JSON.parse(raw)
      data = p.data
      onboarded = !!p.onboarded
      // Namnbyte: ”Holdingbolag” heter nu ”Eget företag”.
      data?.privateAssets?.forEach((x) => {
        if (x.name.startsWith('Holdingbolag')) x.name = x.name.replace(/^Holdingbolag/, 'Eget företag')
      })
    } catch {
      /* trasig fil: börja om */
    }
  }
  // Demoanvändare skapade före den gemensamma ekonomin får exempeldata för den också.
  if (data && !data.household && profile?.demo) data.household = demoHousehold(data, data.seededAt)
  // Demoanvändare skapade före lån och nettoförmögenhet får exempel på det också.
  if (data && !data.loans && profile?.demo) Object.assign(data, demoWealth(data, isoDate(new Date())))
  // ISK och eget företag: ett gemensamt värde för Pension och alla pensionsscenarier.
  if (data) syncLinked(data, isoDate(new Date()))
  const lastTx = data?.transactions.reduce((m, t) => (t.date > m ? t.date : m), '')
  set({
    profiles,
    profile,
    data,
    onboarded,
    undoStack: [],
    syncing: null,
    hide: !!data?.settings.hideOnStart,
    // I webbläsarläget finns inget lås; i Mac-appen har main redan avgjort det.
    locked: false,
    privateLocked: window.saldo ? privateLocked : isPrivateLocked(profile?.id ?? ''),
    // Senaste månaden med transaktioner (i början av en månad, eller med exempeldata, är innevarande månad ofta tom).
    period: monthKey(lastTx || isoDate(new Date())),
    lastSync: data?.accounts.find((a) => a.kind === 'bank')?.updatedAt.slice(11, 16) ?? nowTime()
  })
  // Bilagor som ingen transaktion längre pekar på (borttagna, ångra-historiken är tömd) raderas.
  if (data && window.saldo) {
    const keep = data.transactions.flatMap((t) => t.attachments?.map((a) => a.id) ?? [])
    window.saldo.attachments.prune(keep).catch(() => undefined)
  }
}

/** Släpper all data ur minnet när appen låses. */
function dropData(set: SetState) {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = null
  pending = null
  set({ locked: true, data: null, onboarded: false, undoStack: [], paletteOpen: false, syncing: null })
}

/** Det privata låset låg tidigare i localStorage: flytta det till main (som kräver Touch ID för att låsa upp). */
async function migratePrivateLock(id: string, mainSays: boolean) {
  if (!window.saldo || !isPrivateLocked(id)) return
  if (!mainSays) {
    const ok = await window.saldo.auth.lockPrivate().catch(() => false)
    if (ok) useStore.setState({ privateLocked: true })
  }
  setPrivateLock(id, false)
}

/** Main låste (inaktivitet, skärmlås, viloläge) eller vägrade lätta på låset. */
export function listenToMain() {
  if (!window.saldo) return () => undefined
  const offLock = window.saldo.auth.onLocked(async () => {
    await flush()
    dropData(useStore.setState)
  })
  const offPolicy = window.saldo.auth.onPolicyKept((p) => {
    const lockAfter = p.lockAfterMin >= 60 ? '1 timme' : p.lockAfterMin >= 15 ? '15 minuter' : '5 minuter'
    useStore.getState().update((d) => {
      d.settings.touchId = p.requireAuth
      d.settings.lockAfter = lockAfter
    })
    toastError('Touch ID krävs för att stänga av eller förlänga låset. Inställningen är oförändrad.')
  })
  return () => {
    offLock()
    offPolicy()
  }
}
const nowTime = () => {
  const d = new Date()
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export const useStore = create<State>((set, get) => ({
  ready: false,
  profiles: [],
  profile: null,
  data: null,
  onboarded: false,
  theme: 'system',
  systemDark: false,
  hide: false,
  period: monthKey(isoDate(new Date())),
  locked: false,
  privateLocked: false,
  undoStack: [],
  paletteOpen: false,
  intro: null,
  setIntro: (v) => set({ intro: v }),
  syncing: null,
  lastSync: '06:42',

  init: () => (initOnce ??= (async () => {
    let theme: Theme = 'system'
    try {
      const ui = JSON.parse(localStorage.getItem(UI_KEY) || '{}')
      if (ui.theme) theme = ui.theme
    } catch {
      /* ignoreras */
    }
    const systemDark = window.saldo ? (await window.saldo.systemTheme()) === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
    let list = await profileApi.list()
    // ?demo (webbläsarläget) och första starten på Windows (versionen som delas): en användare med
    // påhittad exempeldata. Nya användare kan skapas som vanligt.
    if ((new URLSearchParams(location.search).has('demo') || window.saldo?.platform === 'win32') && !list.profiles.length) {
      await createDemo()
      list = await profileApi.list()
    }
    set({ theme, systemDark, profiles: list.profiles })
    // En enda användare öppnas direkt; annars visas användarväljaren.
    if (list.profiles.length === 1) await get().openProfile(list.profiles[0].id)
    set({ ready: true })
  })()),

  openProfile: async (id) => {
    await flush()
    let res: OpenResult
    try {
      res = await profileApi.open(id)
    } catch {
      toastError('Användaren kunde inte öppnas.')
      return
    }
    const list = await profileApi.list()
    const profile = list.profiles.find((p) => p.id === id) ?? null
    if (res.error) {
      // Filen gick inte att läsa: visa felet och gå inte vidare till Kom igång (det skulle skriva över datan).
      set({ profiles: list.profiles, profile: null, data: null, onboarded: false, locked: false })
      toastError(res.message ?? 'Datan kunde inte läsas.')
      return
    }
    if (res.locked) {
      set({ profiles: list.profiles, profile, data: null, onboarded: false, undoStack: [], syncing: null, locked: true, privateLocked: res.privateLocked })
      return
    }
    applyOpened(set, list.profiles, profile, res.data, res.privateLocked)
    await migratePrivateLock(id, res.privateLocked)
  },

  createProfile: async (name) => {
    const p = await profileApi.create(name)
    await get().openProfile(p.id)
    set({ intro: 'first' })
  },

  openDemo: async () => {
    await flush()
    const id = get().profiles.find((p) => p.demo)?.id ?? (await createDemo())
    await get().openProfile(id)
  },

  renameProfile: async (id, name) => {
    const list = await profileApi.rename(id, name)
    set({ profiles: list.profiles, profile: list.profiles.find((p) => p.id === get().profile?.id) ?? get().profile })
  },

  removeProfile: async (id) => {
    // Main kan kräva Touch ID; misslyckas det kastas ett fel och inget ändras här.
    const list = await profileApi.remove(id)
    if (get().profile?.id === id) {
      if (saveTimer) clearTimeout(saveTimer)
      pending = null
      set({ profile: null, data: null, onboarded: false, undoStack: [], locked: false })
    }
    setPrivateLock(id, false)
    set({ profiles: list.profiles })
  },

  switchUser: async () => {
    await flush()
    const list = await profileApi.list()
    set({ profiles: list.profiles, profile: null, data: null, onboarded: false, undoStack: [], locked: false, syncing: null, paletteOpen: false })
  },

  update: (fn, label) => {
    const cur = get().data
    if (!cur) return
    const next = clone(cur)
    fn(next)
    const undoStack = label ? [...get().undoStack.slice(-29), { label, data: cur }] : get().undoStack
    set({ data: next, undoStack })
    persist(next, get().onboarded)
  },

  undo: () => {
    const st = get().undoStack
    const last = st[st.length - 1]
    if (!last) return null
    set({ data: last.data, undoStack: st.slice(0, -1) })
    persist(last.data, get().onboarded)
    return last.label
  },

  setTheme: (theme) => {
    set({ theme })
    persistUi({ theme, period: get().period })
  },
  setSystemDark: (systemDark) => set({ systemDark }),
  toggleHide: () => set({ hide: !get().hide }),
  setPeriod: (period) => set({ period }),
  setPalette: (paletteOpen) => set({ paletteOpen }),

  finishOnboarding: (withExample, patch) => {
    const base = withExample ? seedData() : emptyData(isoDate(new Date()))
    if (patch) base.settings = { ...base.settings, ...patch }
    set({ data: base, onboarded: true, undoStack: [] })
    persist(base, true)
  },

  resetData: (mode) => {
    const cur = get().data
    const base = mode === 'example' ? seedData() : emptyData(isoDate(new Date()))
    if (cur) base.settings = { ...cur.settings, key: mode === 'example' ? base.settings.key : cur.settings.key }
    set({ data: base, undoStack: [] })
    persist(base, true)
  },

  unlock: async () => {
    if (!window.saldo) {
      set({ locked: false })
      return 'ok'
    }
    const r = await window.saldo.auth.unlock()
    if (!r.ok) return r.reason
    if (r.error) {
      toastError(r.message ?? 'Datan kunde inte läsas.')
      set({ profile: null, data: null, locked: false })
      return 'denied'
    }
    const list = await profileApi.list()
    const id = get().profile?.id
    applyOpened(set, list.profiles, list.profiles.find((p) => p.id === id) ?? get().profile, r.data, get().privateLocked)
    if (id) await migratePrivateLock(id, get().privateLocked)
    return 'ok'
  },
  lock: async (reason = 'user') => {
    if (!get().profile || get().locked) return
    await flush()
    if (window.saldo && !(await window.saldo.auth.lock(reason).catch(() => false))) return
    dropData(set)
  },

  lockPrivate: async () => {
    const p = get().profile
    if (!p) return false
    if (window.saldo) {
      if (!(await window.saldo.auth.lockPrivate().catch(() => false))) return false
    } else setPrivateLock(p.id, true)
    // Ångra-historiken gäller privata ändringar: den ska inte gå att använda medan det är låst.
    set({ privateLocked: true, undoStack: [], paletteOpen: false })
    return true
  },

  unlockPrivate: async () => {
    const p = get().profile
    if (!p) return 'denied'
    if (window.saldo) {
      const r = await window.saldo.auth.unlockPrivate().catch(() => 'denied' as const)
      if (r !== 'ok') return r
    } else setPrivateLock(p.id, false)
    set({ privateLocked: false })
    return 'ok'
  },

  sync: async () => {
    const d = get().data
    if (!d || get().syncing) return null
    const today = isoDate(new Date())
    let summary: SyncSummary | null = null
    // Riktiga bankkopplingar via Enable Banking (Mac-appen).
    if (window.saldo && d.accounts.some((a) => a.eb)) {
      summary = await syncAll(() => get().data!, get().update, (msg) => set({ syncing: msg }))
    }
    // Konton utan riktig koppling (exempeldata): uppdatera bara tidpunkten.
    const demo = d.accounts.filter((a) => a.kind === 'bank' && !a.eb && (!a.consentUntil || a.consentUntil >= today))
    for (let i = 0; i < demo.length; i++) {
      set({ syncing: `Synkar ${demo[i].bank}… ${i + 1} av ${demo.length} konton` })
      await new Promise((r) => setTimeout(r, 300))
    }
    const t = nowTime()
    if (demo.length)
      get().update((x) => {
        x.accounts.forEach((a) => {
          if (demo.some((b) => b.id === a.id)) a.updatedAt = `${today}T${t}`
        })
      })
    set({ syncing: null, lastSync: t })
    return summary
  }
}))

export const useData = () => useStore((s) => s.data!)
export const isDark = (s: Pick<State, 'theme' | 'systemDark'>) => s.theme === 'dark' || (s.theme === 'system' && s.systemDark)
