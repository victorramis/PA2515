import { app, ipcMain } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { ProfileInfo, ProfileList } from '../shared/bridge'

/**
 * Användarprofiler. Varje användare har en egen krypterad datafil och en egen Enable Banking-nyckel
 * i userData/profiles/. Ingen extra inloggning: man väljer användare när Saldo startar.
 */

const dir = () => join(app.getPath('userData'), 'profiles')
const indexFile = () => join(app.getPath('userData'), 'profiles.json')
export const profileData = (id: string) => join(dir(), `${safe(id)}.bin`)
export const profileKey = (id: string) => join(dir(), `${safe(id)}-enable-banking-key.bin`)
export const profileClaudeKey = (id: string) => join(dir(), `${safe(id)}-claude-key.bin`)
const safe = (id: string) => id.replace(/[^a-zA-Z0-9-]/g, '')

const COLORS = ['#2E7D8C', '#D9822B', '#5B6BD6', '#C4537A', '#3F9B5F', '#B5932A', '#8A5CC2', '#3E95CF', '#A8674A']

let active: string | null = null
export const activeProfile = () => active

function write(list: ProfileList) {
  mkdirSync(dir(), { recursive: true })
  writeFileSync(indexFile(), JSON.stringify(list, null, 2), 'utf8')
}

/** Läser användarlistan. Första gången flyttas befintlig data (från före flera användare) till en första användare. */
export function readProfiles(): ProfileList {
  if (existsSync(indexFile())) {
    try {
      return JSON.parse(readFileSync(indexFile(), 'utf8')) as ProfileList
    } catch {
      /* trasig fil: börja om nedan utan att röra datafilerna */
    }
  }
  const list: ProfileList = { profiles: [], last: null }
  const oldData = join(app.getPath('userData'), 'saldo-data.bin')
  const oldKey = join(app.getPath('userData'), 'enable-banking-key.bin')
  if (existsSync(oldData)) {
    const id = randomUUID()
    mkdirSync(dir(), { recursive: true })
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

export function registerProfiles(decrypt: (b: Buffer) => string, encrypt: (s: string) => Buffer) {
  ipcMain.handle('profiles:list', () => readProfiles())

  ipcMain.handle('profiles:create', (_e, name: string, demo?: boolean): ProfileInfo => {
    const list = readProfiles()
    const used = new Set(list.profiles.map((p) => p.color))
    const p: ProfileInfo = { id: randomUUID(), name: name.trim().slice(0, 40) || 'Ny användare', color: COLORS.find((c) => !used.has(c)) ?? COLORS[list.profiles.length % COLORS.length], createdAt: new Date().toISOString().slice(0, 10), ...(demo ? { demo: true } : {}) }
    list.profiles.push(p)
    write(list)
    return p
  })

  ipcMain.handle('profiles:rename', (_e, id: string, name: string) => {
    const list = readProfiles()
    const p = list.profiles.find((x) => x.id === id)
    if (p && name.trim()) p.name = name.trim().slice(0, 40)
    write(list)
    return list
  })

  /** Tar bort användaren med all data och nyckel. Går inte att ångra. */
  ipcMain.handle('profiles:delete', (_e, id: string) => {
    const list = readProfiles()
    list.profiles = list.profiles.filter((x) => x.id !== id)
    if (list.last === id) list.last = list.profiles[0]?.id ?? null
    for (const f of [profileData(id), profileKey(id), profileClaudeKey(id)]) if (existsSync(f)) rmSync(f)
    if (active === id) active = null
    write(list)
    return list
  })

  /** Öppnar en användare: blir aktiv för sparande och bankanrop, och datan returneras. */
  ipcMain.handle('profiles:open', (_e, id: string): string | null => {
    const list = readProfiles()
    const p = list.profiles.find((x) => x.id === id)
    if (!p) throw new Error('Användaren finns inte.')
    active = id
    p.lastOpened = new Date().toISOString().slice(0, 16).replace('T', ' ')
    list.last = id
    write(list)
    if (!existsSync(profileData(id))) return null
    try {
      return decrypt(readFileSync(profileData(id)))
    } catch {
      return null
    }
  })

  ipcMain.handle('state:save', (_e, json: string) => {
    if (!active) return
    mkdirSync(dir(), { recursive: true })
    writeFileSync(profileData(active), encrypt(json))
  })
}
