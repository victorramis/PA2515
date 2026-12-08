import { contextBridge, ipcRenderer } from 'electron'

/**
 * Det enda gränssnittet får se av Electron: namngivna funktioner som var och en anropar en kanal.
 * ipcRenderer, Node och Electron exponeras aldrig. Preloaden körs i sandlåda (sandbox: true).
 * Main kontrollerar själv avsändare och argument för varje kanal.
 */
import type { SaldoBridge } from '../shared/bridge'

const api: SaldoBridge = {
  platform: process.platform,
  profiles: {
    list: () => ipcRenderer.invoke('profiles:list'),
    create: (name, demo) => ipcRenderer.invoke('profiles:create', name, !!demo),
    rename: (id, name) => ipcRenderer.invoke('profiles:rename', id, name),
    remove: (id) => ipcRenderer.invoke('profiles:delete', id),
    open: (id) => ipcRenderer.invoke('profiles:open', id)
  },
  auth: {
    lock: (reason) => ipcRenderer.invoke('auth:lock', reason),
    unlock: () => ipcRenderer.invoke('auth:unlock'),
    lockPrivate: () => ipcRenderer.invoke('auth:private-lock'),
    unlockPrivate: () => ipcRenderer.invoke('auth:private-unlock'),
    onLocked: (cb) => {
      const h = (_e: unknown, reason: string) => cb(String(reason))
      ipcRenderer.on('auth:locked', h)
      return () => ipcRenderer.removeListener('auth:locked', h)
    },
    onPolicyKept: (cb) => {
      const h = (_e: unknown, p: { requireAuth: boolean; lockAfterMin: number }) => cb(p)
      ipcRenderer.on('auth:policy-kept', h)
      return () => ipcRenderer.removeListener('auth:policy-kept', h)
    }
  },
  saveState: (json) => ipcRenderer.invoke('state:save', json),
  importKeyFile: () => ipcRenderer.invoke('key:import'),
  openMinPension: () => ipcRenderer.invoke('minpension:open'),
  readMinPension: () => ipcRenderer.invoke('minpension:read'),
  closeMinPension: () => ipcRenderer.invoke('minpension:close'),
  saveMinPensionDebug: () => ipcRenderer.invoke('minpension:debug'),
  onMinPension: (cb) => {
    const h = (_e: unknown, ev: 'navigated' | 'closed' | 'found', payload?: unknown) => cb(ev, payload)
    ipcRenderer.on('minpension:event', h)
    return () => ipcRenderer.removeListener('minpension:event', h)
  },
  eb: {
    application: (appId) => ipcRenderer.invoke('eb:application', appId),
    banks: (appId, country) => ipcRenderer.invoke('eb:banks', appId, country),
    connect: (req) => ipcRenderer.invoke('eb:connect', req),
    balances: (appId, uid) => ipcRenderer.invoke('eb:balances', appId, uid),
    transactions: (appId, uid, dateFrom, longest) => ipcRenderer.invoke('eb:transactions', appId, uid, dateFrom, longest),
    deleteSession: (appId, sessionId) => ipcRenderer.invoke('eb:delete-session', appId, sessionId)
  },
  claude: {
    keyStatus: () => ipcRenderer.invoke('claude:key-status'),
    setKey: (key) => ipcRenderer.invoke('claude:key-set', key),
    removeKey: () => ipcRenderer.invoke('claude:key-remove'),
    turn: (req) => ipcRenderer.invoke('claude:turn', req),
    abort: (id) => ipcRenderer.invoke('claude:abort', id),
    onEvent: (cb) => {
      const h = (_e: unknown, ev: Parameters<typeof cb>[0]) => cb(ev)
      ipcRenderer.on('claude:event', h)
      return () => ipcRenderer.removeListener('claude:event', h)
    }
  },
  canTouchId: () => ipcRenderer.invoke('touchid:can'),
  saveFile: (name, content) => ipcRenderer.invoke('file:save', name, content),
  pickFile: (ext) => ipcRenderer.invoke('file:pick', ext),
  attachments: {
    add: () => ipcRenderer.invoke('attach:add'),
    read: (id) => ipcRenderer.invoke('attach:read', id),
    save: (id, name) => ipcRenderer.invoke('attach:save', id, name),
    prune: (keep) => ipcRenderer.invoke('attach:prune', keep)
  },
  saveReportPdf: (name) => ipcRenderer.invoke('report:pdf', name),
  systemTheme: () => ipcRenderer.invoke('theme:system'),
  windowTheme: (t) => ipcRenderer.invoke('theme:window', t),
  onSystemTheme: (cb) => {
    const h = (_e: unknown, t: 'light' | 'dark') => cb(t)
    ipcRenderer.on('theme:changed', h)
    return () => ipcRenderer.removeListener('theme:changed', h)
  }
}

contextBridge.exposeInMainWorld('saldo', api)
