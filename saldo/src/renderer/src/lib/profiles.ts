import type { OpenResult, ProfileInfo, ProfileList } from '../../../shared/bridge'

/** Användarprofiler: i Mac-appen via main-processen, i webbläsarläget i localStorage. */

const LIST = 'saldo-profiles-v1'
const OLD = 'saldo-state-v1'
const dataKey = (id: string) => `${OLD}:${id}`
const COLORS = ['#2E7D8C', '#D9822B', '#5B6BD6', '#C4537A', '#3F9B5F', '#B5932A', '#8A5CC2', '#3E95CF', '#A8674A']
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `p-${Date.now().toString(36)}`)
const today = () => new Date().toISOString().slice(0, 10)

let activeId: string | null = null

function lsRead(): ProfileList {
  try {
    const raw = localStorage.getItem(LIST)
    if (raw) return JSON.parse(raw)
  } catch {
    /* lagring saknas */
  }
  const list: ProfileList = { profiles: [], last: null }
  try {
    const old = localStorage.getItem(OLD)
    if (old) {
      const id = newId()
      localStorage.setItem(dataKey(id), old)
      localStorage.removeItem(OLD)
      list.profiles.push({ id, name: 'Min profil', color: COLORS[0], createdAt: today() })
      list.last = id
    }
    localStorage.setItem(LIST, JSON.stringify(list))
  } catch {
    /* lagring saknas */
  }
  return list
}
function lsWrite(list: ProfileList) {
  try {
    localStorage.setItem(LIST, JSON.stringify(list))
  } catch {
    /* lagring saknas */
  }
}

export const profileApi = {
  async list(): Promise<ProfileList> {
    return window.saldo ? window.saldo.profiles.list() : lsRead()
  },
  async create(name: string, demo = false): Promise<ProfileInfo> {
    if (window.saldo) return window.saldo.profiles.create(name, demo)
    const list = lsRead()
    const used = new Set(list.profiles.map((p) => p.color))
    const p: ProfileInfo = { id: newId(), name: name.trim().slice(0, 40) || 'Ny användare', color: COLORS.find((c) => !used.has(c)) ?? COLORS[0], createdAt: today(), ...(demo ? { demo: true } : {}) }
    list.profiles.push(p)
    lsWrite(list)
    return p
  },
  async rename(id: string, name: string): Promise<ProfileList> {
    if (window.saldo) return window.saldo.profiles.rename(id, name)
    const list = lsRead()
    const p = list.profiles.find((x) => x.id === id)
    if (p && name.trim()) p.name = name.trim().slice(0, 40)
    lsWrite(list)
    return list
  },
  async remove(id: string): Promise<ProfileList> {
    if (activeId === id) activeId = null
    if (window.saldo) return window.saldo.profiles.remove(id)
    const list = lsRead()
    list.profiles = list.profiles.filter((x) => x.id !== id)
    if (list.last === id) list.last = list.profiles[0]?.id ?? null
    try {
      localStorage.removeItem(dataKey(id))
    } catch {
      /* lagring saknas */
    }
    lsWrite(list)
    return list
  },
  async open(id: string): Promise<OpenResult> {
    activeId = id
    if (window.saldo) return window.saldo.profiles.open(id)
    const list = lsRead()
    const p = list.profiles.find((x) => x.id === id)
    if (p) p.lastOpened = new Date().toISOString().slice(0, 16).replace('T', ' ')
    list.last = id
    lsWrite(list)
    // Webbläsarläget (utveckling/demo): okrypterat i webbläsarens lagring och utan lås.
    try {
      return { data: localStorage.getItem(dataKey(id)), locked: false, privateLocked: false }
    } catch {
      return { data: null, locked: false, privateLocked: false }
    }
  },
  async save(json: string): Promise<void> {
    if (!activeId) return
    if (window.saldo) return window.saldo.saveState(json)
    try {
      localStorage.setItem(dataKey(activeId), json)
    } catch {
      /* lagring saknas */
    }
  }
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?'
