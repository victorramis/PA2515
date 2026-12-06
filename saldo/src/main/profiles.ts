import { app } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import type { ProfileInfo, ProfileList } from '../shared/bridge'
import { legacyDecrypt, vault } from './keystore'
import { secLog } from './seclog'
import { atomicWrite, ensurePrivateDir, isSealed, removeWithBackups, safeRead, VaultError, type Purpose } from './vault'

/**
 * Användarprofiler och deras krypterade filer i <userData>/profiles/ (katalogen 0700, filerna 0600).
 *
 *   profiles.bin                    användarlistan och säkerhetsinställningar (krypterad, ägare "global")
 *   profiles/<id>.bin               användarens data (krypterad, ägare = id), föregående version i .prev
 *   profiles/<id>-enable-banking-key.bin, profiles/<id>-claude-key.bin   nycklar (krypterade)
 *
 * Filer i äldre format (ENC1 = safeStorage direkt, eller klartext) läses och skrivs om i det nya
 * formatet. Den gamla filen ersätts först när den nya har skrivits och kunnat läsas tillbaka.
 */

export const MAX_DATA_BYTES = 200 * 1024 * 1024

const root = () => app.getPath('userData')
const dir = () => join(root(), 'profiles')
const indexFile = () => join(root(), 'profiles.bin')
const legacyIndexFile = () => join(root(), 'profiles.json')
const safe = (id: string) => id.replace(/[^a-zA-Z0-9-]/g, '')
export const profileData = (id: string) => join(dir(), `${safe(id)}.bin`)
export const profileKey = (id: string) => join(dir(), `${safe(id)}-enable-banking-key.bin`)
export const profileClaudeKey = (id: string) => join(dir(), `${safe(id)}-claude-key.bin`)

const COLORS = ['#2E7D8C', '#D9822B', '#5B6BD6', '#C4537A', '#3F9B5F', '#B5932A', '#8A5CC2', '#3E95CF', '#A8674A']

/** Säkerhetsinställningar som bara main bestämmer över. */
export interface ProfileSecurity {
  /** Touch ID krävs för att öppna och efter inaktivitet. */
  requireAuth: boolean
  lockAfterMin: number
  /** Touch ID har fungerat för den här användaren på den här datorn: då godtas inte att det saknas. */
  touchIdBound: boolean
  /** De privata delarna är låsta (bara den gemensamma ekonomin). */
  privateLocked: boolean
}
export interface ProfileEntry extends ProfileInfo {
  security?: ProfileSecurity
}
interface Index {
  profiles: ProfileEntry[]
  last: string | null
}

export const DEFAULT_SECURITY: ProfileSecurity = { requireAuth: false, lockAfterMin: 5, touchIdBound: false, privateLocked: false }

let active: string | null = null
export const activeProfile = () => active
export const setActiveProfile = (id: string | null) => {
  active = id
}

/** Läser en krypterad fil. Filer i äldre format skrivs om i nytt format (migrering). */
export function readSecret(path: string, purpose: Purpose, owner: string, maxBytes = MAX_DATA_BYTES): string | null {
  const buf = safeRead(path, maxBytes)
  if (!buf) {
    // Avbruten skrivning: använd föregående version om den finns.
    const prev = safeRead(`${path}.prev`, maxBytes)
    if (!prev || !isSealed(prev)) return null
    secLog('storage.restored-previous', { purpose })
    return vault().open(prev, purpose, owner).toString('utf8')
  }
  if (isSealed(buf)) return vault().open(buf, purpose, owner).toString('utf8')
  // Äldre format.
  let text: string
  let plaintext: boolean
  try {
    ;({ text, plaintext } = legacyDecrypt(buf))
  } catch {
    secLog('storage.legacy-decrypt-failed', { purpose })
    throw new VaultError('Filen i äldre format kunde inte låsas upp.', 'integrity')
  }
  const sealed = vault().seal(text, purpose, owner)
  if (vault().open(sealed, purpose, owner).toString('utf8') !== text) throw new VaultError('Migreringen kunde inte verifieras.', 'integrity')
  atomicWrite(path, sealed)
  secLog('storage.migrated', { purpose, fromPlaintext: plaintext })
  return text
}

export function writeSecret(path: string, purpose: Purpose, owner: string, text: string, keepPrevious = false) {
  atomicWrite(path, vault().seal(text, purpose, owner), keepPrevious)
}

function write(list: Index) {
  ensurePrivateDir(dir())
  writeSecret(indexFile(), 'index', 'global', JSON.stringify(list), true)
}

const isEntry = (p: unknown): p is ProfileEntry => !!p && typeof p === 'object' && typeof (p as ProfileEntry).id === 'string' && typeof (p as ProfileEntry).name === 'string'

function parseIndex(text: string): Index {
  const raw = JSON.parse(text) as Partial<Index>
  const profiles = Array.isArray(raw.profiles) ? raw.profiles.filter(isEntry) : []
  return { profiles, last: typeof raw.last === 'string' ? raw.last : null }
}

/** Läser användarlistan. Migrerar profiles.json (klartext) och data från före flera användare. */
export function readIndex(): Index {
  ensurePrivateDir(root())
  const text = readSecret(indexFile(), 'index', 'global', 16 * 1024 * 1024)
  if (text) return parseIndex(text)
  const legacy = legacyIndexFile()
  if (existsSync(legacy)) {
    const b = safeRead(legacy, 16 * 1024 * 1024)
    try {
      const list = parseIndex(b!.toString('utf8'))
      write(list)
      // Klartextfilen tas bort först när den krypterade kopian finns.
      if (readSecret(indexFile(), 'index', 'global')) rmSync(legacy)
      secLog('storage.migrated', { purpose: 'index', fromPlaintext: true })
      return list
    } catch {
      secLog('storage.legacy-index-unreadable', {})
    }
  }
  const list: Index = { profiles: [], last: null }
  const oldData = join(root(), 'saldo-data.bin')
  const oldKey = join(root(), 'enable-banking-key.bin')
  if (existsSync(oldData)) {
    const id = randomUUID()
    ensurePrivateDir(dir())
    renameSync(oldData, profileData(id))
    if (existsSync(oldKey)) renameSync(oldKey, profileKey(id))
    let name = 'Min profil'
    try {
      const u = userInfo().username
      if (u) name = u.charAt(0).toUpperCase() + u.slice(1)
    } catch {
      /* användarnamn saknas */
    }
    list.profiles.push({ id, name, color: COLORS[0], createdAt: new Date().toISOString().slice(0, 10) })
    list.last = id
  }
  write(list)
  return list
}

/** Det som gränssnittet får se: inga interna säkerhetsfält utom om användaren är låst. */
export function publicList(list: Index): ProfileList {
  return {
    last: list.last,
    profiles: list.profiles.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      createdAt: p.createdAt,
      ...(p.demo ? { demo: true } : {}),
      ...(p.lastOpened ? { lastOpened: p.lastOpened } : {}),
      ...(p.security?.requireAuth ? { protected: true } : {})
    }))
  }
}

export const security = (p: ProfileEntry): ProfileSecurity => ({ ...DEFAULT_SECURITY, ...p.security })

export function getEntry(id: string): ProfileEntry | null {
  return readIndex().profiles.find((p) => p.id === id) ?? null
}

export function updateEntry(id: string, fn: (p: ProfileEntry) => void) {
  const list = readIndex()
  const p = list.profiles.find((x) => x.id === id)
  if (!p) return
  fn(p)
  write(list)
}

export function createProfile(name: string, demo: boolean): ProfileInfo {
  const list = readIndex()
  const used = new Set(list.profiles.map((p) => p.color))
  const p: ProfileEntry = {
    id: randomUUID(),
    name: name.trim().slice(0, 40) || 'Ny användare',
    color: COLORS.find((c) => !used.has(c)) ?? COLORS[list.profiles.length % COLORS.length],
    createdAt: new Date().toISOString().slice(0, 10),
    ...(demo ? { demo: true } : {})
  }
  list.profiles.push(p)
  write(list)
  return publicList({ profiles: [p], last: null }).profiles[0]
}

export function renameProfile(id: string, name: string): ProfileList {
  const list = readIndex()
  const p = list.profiles.find((x) => x.id === id)
  if (p && name.trim()) p.name = name.trim().slice(0, 40)
  write(list)
  return publicList(list)
}

/** Tar bort användaren med all data, föregående versioner och nycklar. Går inte att ångra. */
export function deleteProfile(id: string): ProfileList {
  const list = readIndex()
  list.profiles = list.profiles.filter((x) => x.id !== id)
  if (list.last === id) list.last = list.profiles[0]?.id ?? null
  for (const f of [profileData(id), profileKey(id), profileClaudeKey(id)]) removeWithBackups(f)
  // Rester efter avbrutna skrivningar.
  if (existsSync(dir())) for (const f of readdirSync(dir())) if (f.startsWith(`${safe(id)}`) && f.includes('.tmp-')) rmSync(join(dir(), f), { force: true })
  if (active === id) active = null
  write(list)
  secLog('profile.deleted', {})
  return publicList(list)
}

export function markOpened(id: string) {
  const list = readIndex()
  const p = list.profiles.find((x) => x.id === id)
  if (!p) throw new Error('Användaren finns inte.')
  p.lastOpened = new Date().toISOString().slice(0, 16).replace('T', ' ')
  list.last = id
  write(list)
}

export const readProfileData = (id: string) => readSecret(profileData(id), 'data', id)
export const writeProfileData = (id: string, json: string) => writeSecret(profileData(id), 'data', id, json, true)
