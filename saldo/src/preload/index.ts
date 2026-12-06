import { contextBridge, ipcRenderer } from 'electron'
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
  promptTouchId: (reason, strict) => ipcRenderer.invoke('touchid:prompt', reason, !!strict),
  canTouchId: () => ipcRenderer.invoke('touchid:can'),
  saveFile: (name, content) => ipcRenderer.invoke('file:save', name, content),
  pickFile: (ext) => ipcRenderer.invoke('file:pick', ext),
  systemTheme: () => ipcRenderer.invoke('theme:system'),
  onSystemTheme: (cb) => {
    const h = (_e: unknown, t: 'light' | 'dark') => cb(t)
    ipcRenderer.on('theme:changed', h)
    return () => ipcRenderer.removeListener('theme:changed', h)
  }
}

contextBridge.exposeInMainWorld('saldo', api)
