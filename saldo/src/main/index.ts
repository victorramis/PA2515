import { app, BrowserWindow, dialog, Menu, nativeTheme, systemPreferences } from 'electron'
import { createPrivateKey } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { applyPolicy, endSession, isLocked, lock, needsPrivate, needsProfile, needsUnlocked, needsUnlockedOrGrace, reauth, setAuthOwner, startIdleWatch, startSession, unlocked, verify } from './auth'
import { registerAttachments, removeAllAttachments } from './attachments'
import { registerClaude } from './claude'
import { registerEnableBanking } from './enablebanking'
import { registerMinPension } from './minpension'
import {
  activeProfile,
  createProfile,
  deleteProfile,
  getEntry,
  markOpened,
  MAX_DATA_BYTES,
  profileKey,
  publicList,
  readIndex,
  readProfileData,
  readSecret,
  renameProfile,
  security,
  setActiveProfile,
  updateEntry,
  writeProfileData,
  writeSecret
} from './profiles'
import { initVault, migrateLegacyFiles } from './keystore'
import { initSecLog, secLog } from './seclog'
import { APP_ORIGIN, Denied, guardMainNavigation, handle, hardenAllContents, registerAppScheme, serveApp, setMainContents } from './security'
import { UUID, v } from './validate'
import { safeRead, VaultError } from './vault'

const isMac = process.platform === 'darwin'
const isWin = process.platform === 'win32'
const isDev = !app.isPackaged

// Inga felsökningsportar eller andra Chromium-flaggor från kommandoraden i den paketerade appen.
if (!isDev) {
  for (const flag of ['remote-debugging-port', 'remote-debugging-pipe', 'inspect', 'inspect-brk', 'js-flags']) {
    if (app.commandLine.hasSwitch(flag)) {
      app.commandLine.removeSwitch(flag)
    }
  }
}
// En instans åt gången: två instanser kan annars skriva samma fil samtidigt.
if (!app.requestSingleInstanceLock()) app.quit()

registerAppScheme()
initSecLog(app.getPath('userData'))

let main: BrowserWindow | null = null
const mainWc = () => (main && !main.isDestroyed() ? main.webContents : null)
setMainContents(mainWc)
setAuthOwner(mainWc)

/** Användare vars datafil inte gick att läsa: får inte skrivas över av ett tomt läge. */
const unreadable = new Set<string>()

function createWindow(): void {
  main = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1200,
    minHeight: 760,
    show: false,
    title: 'Saldo',
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    trafficLightPosition: { x: 18, y: 20 },
    // Windows: egen titelrad, med systemets knappar (minimera, maximera, stäng) uppe till höger.
    titleBarOverlay: isWin ? { color: '#00000000', symbolColor: nativeTheme.shouldUseDarkColors ? '#E8EAED' : '#1F2328', height: 52 } : undefined,
    vibrancy: isMac ? 'sidebar' : undefined,
    visualEffectState: 'followWindow',
    backgroundColor: isMac ? '#00000000' : nativeTheme.shouldUseDarkColors ? '#15171A' : '#F4F5F6',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      experimentalFeatures: false,
      enableBlinkFeatures: undefined,
      webviewTag: false,
      navigateOnDragDrop: false,
      spellcheck: false,
      safeDialogs: true,
      devTools: isDev
    }
  })
  main.on('ready-to-show', () => main?.show())
  main.on('closed', () => (main = null))
  guardMainNavigation(main.webContents)
  if (isDev && process.env.ELECTRON_RENDERER_URL) main.loadURL(process.env.ELECTRON_RENDERER_URL)
  else main.loadURL(`${APP_ORIGIN}/index.html`)
}

/** Menyn utan utvecklarverktyg och omladdning i den paketerade appen. */
function setMenu() {
  if (isDev) return
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    { role: 'editMenu' },
    { label: 'Fönster', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'togglefullscreen' }, { role: 'close' }] }
  ]
  // Windows: ingen menyrad (fönstret har egen titelrad); kortkommandona finns i appen.
  Menu.setApplicationMenu(isWin ? null : Menu.buildFromTemplate(template))
}

const touchIdAvailable = () => isMac && systemPreferences.canPromptTouchID()

function openError(e: unknown) {
  if (e instanceof VaultError) {
    secLog('storage.read-failed', { code: e.code })
    return { error: e.code === 'unavailable' ? ('unavailable' as const) : ('unreadable' as const), message: e.message }
  }
  secLog('storage.read-failed', { code: 'other' })
  return { error: 'unreadable' as const, message: 'Datan kunde inte läsas.' }
}

/** Läser användarens data efter upplåsning. Misslyckas läsningen blockeras sparande för användaren. */
function loadData(id: string) {
  try {
    const data = readProfileData(id)
    unreadable.delete(id)
    return { data }
  } catch (e) {
    unreadable.add(id)
    return openError(e)
  }
}

function registerCore() {
  const name = v.string({ max: 200 })
  const id = v.string({ max: 36, pattern: UUID })

  handle('profiles:list', [], () => publicList(readIndex()))
  handle('profiles:create', [name, v.optional(v.bool())], (_e, n: string, demo?: boolean) => createProfile(n, !!demo))
  handle('profiles:rename', [id, name], async (_e, pid: string, n: string) => {
    if (pid !== activeProfile()) await reauth(pid, 'byta namn på användaren')
    return renameProfile(pid, n)
  })
  handle('profiles:delete', [id], async (_e, pid: string) => {
    const entry = getEntry(pid)
    if (entry) {
      const sec = security(entry)
      const r = await verify(pid, 'ta bort användaren', { force: sec.privateLocked, strict: sec.privateLocked })
      if (r !== 'ok') throw new Denied('Att ta bort användaren kräver Touch ID.')
    }
    if (pid === activeProfile()) endSession()
    unreadable.delete(pid)
    removeAllAttachments(pid)
    return deleteProfile(pid)
  })

  /** Öppnar en användare. Med lås på returneras ingen data förrän main fått godkänt av Touch ID. */
  handle('profiles:open', [id], (_e, pid: string) => {
    markOpened(pid)
    setActiveProfile(pid)
    startSession(pid)
    const sec = security(getEntry(pid)!)
    if (isLocked()) return { data: null, locked: true, privateLocked: sec.privateLocked }
    return { ...loadData(pid), locked: false, privateLocked: sec.privateLocked }
  })

  handle(
    'state:save',
    [v.string({ max: MAX_DATA_BYTES })],
    (_e, json: string) => {
      const pid = activeProfile()!
      if (unreadable.has(pid)) throw new Denied('Datafilen kunde inte läsas och skrivs därför inte över.')
      let parsed: { data?: { settings?: { touchId?: unknown; lockAfter?: unknown } } | null; onboarded?: unknown }
      try {
        parsed = JSON.parse(json)
      } catch {
        throw new Denied('Ogiltig data.')
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Denied('Ogiltig data.')
      writeProfileData(pid, json)
      applyPolicy(pid, { touchId: parsed.data?.settings?.touchId, lockAfter: parsed.data?.settings?.lockAfter, onboarded: parsed.onboarded === true })
    },
    [needsUnlockedOrGrace]
  )

  // --- Lås ---
  handle('auth:lock', [v.optional(v.literal('user', 'idle'))], (_e, reason?: string) => {
    const pid = activeProfile()
    if (pid && security(getEntry(pid) ?? { id: pid, name: '', color: '', createdAt: '' }).requireAuth) lock(reason ?? 'user')
    return isLocked()
  }, [needsProfile])
  handle('auth:unlock', [], async () => {
    const pid = activeProfile()!
    if (!isLocked()) return { ok: true as const, ...loadData(pid) }
    const r = await verify(pid, 'låsa upp Saldo')
    if (r !== 'ok') return { ok: false as const, reason: r }
    unlocked()
    return { ok: true as const, ...loadData(pid) }
  }, [needsProfile])
  handle('auth:private-lock', [], () => {
    if (!touchIdAvailable()) return false
    updateEntry(activeProfile()!, (p) => (p.security = { ...security(p), privateLocked: true }))
    secLog('auth.private-locked', {})
    return true
  }, [needsUnlocked])
  handle('auth:private-unlock', [], async () => {
    const pid = activeProfile()!
    const r = await verify(pid, 'låsa upp dina privata delar', { force: true, strict: true })
    if (r !== 'ok') return r === 'throttled' ? 'denied' : r
    updateEntry(pid, (p) => (p.security = { ...security(p), privateLocked: false }))
    return 'ok'
  }, [needsUnlocked])
  handle('touchid:can', [], () => touchIdAvailable())

  // --- Filer ---
  handle('key:import', [], async () => {
    const who = activeProfile()!
    await reauth(who, 'importera banknyckeln')
    const r = await dialog.showOpenDialog(main!, {
      title: 'Importera Enable Banking-nyckel',
      filters: [{ name: 'Privat nyckel', extensions: ['pem', 'key'] }],
      properties: ['openFile']
    })
    if (r.canceled || !r.filePaths[0]) return null
    const buf = safeRead(r.filePaths[0], 64 * 1024)
    const pem = buf?.toString('utf8') ?? ''
    try {
      const k = createPrivateKey(pem)
      if (k.asymmetricKeyType !== 'rsa') throw new Error('inte RSA')
    } catch {
      secLog('key.import-rejected', {})
      throw new Error('Filen innehåller ingen giltig privat RSA-nyckel.')
    }
    // Nyckeln lagras krypterad och lämnar aldrig main-processen. JWT för Enable Banking signeras här.
    writeSecret(profileKey(who), 'eb-key', who, pem)
    secLog('key.imported', { kind: 'enable-banking' })
    // Enable Banking döper nyckelfilen efter applikationens id: aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.pem
    const appId = basename(r.filePaths[0]).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0] ?? null
    return { fileName: basename(r.filePaths[0]).slice(0, 120), importedAt: new Date().toISOString().slice(0, 10), appId }
  }, [needsPrivate])

  handle(
    'file:save',
    [v.string({ min: 1, max: 120, pattern: /^[^/\\:\0]+$/ }), v.string({ max: MAX_DATA_BYTES })],
    async (_e, defaultName: string, content: string) => {
      await reauth(activeProfile()!, 'exportera data')
      const r = await dialog.showSaveDialog(main!, { defaultPath: basename(defaultName) })
      if (r.canceled || !r.filePath) return null
      // Exporten skrivs med rättigheter bara för användaren. Innehållet är okrypterat (det står i gränssnittet).
      writeFileSync(r.filePath, content, { encoding: 'utf8', mode: 0o600 })
      secLog('export.saved', { ext: basename(r.filePath).split('.').pop()?.slice(0, 8) })
      return r.filePath
    },
    [needsUnlocked]
  )

  handle(
    'file:pick',
    [v.array(v.string({ min: 1, max: 5, pattern: /^[a-z0-9]+$/ }), { max: 10 })],
    async (_e, extensions: string[]) => {
      const r = await dialog.showOpenDialog(main!, { filters: [{ name: 'Filer', extensions }], properties: ['openFile'] })
      if (r.canceled || !r.filePaths[0]) return null
      const ext = r.filePaths[0].split('.').pop()?.toLowerCase() ?? ''
      if (!extensions.includes(ext)) throw new Error('Filtypen stöds inte.')
      const buf = safeRead(r.filePaths[0], 50 * 1024 * 1024)
      if (!buf) return null
      return { name: basename(r.filePaths[0]).slice(0, 200), data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) }
    },
    [needsUnlocked]
  )

  // Månadsrapporten som PDF: sidan som visas skrivs ut (utskriftsläget döljer menyer och knappar).
  handle(
    'report:pdf',
    [v.string({ min: 5, max: 80, pattern: /^[A-Za-z0-9 ._()åäöÅÄÖ-]+\.pdf$/ })],
    async (e, defaultName: string) => {
      await reauth(activeProfile()!, 'exportera rapporten')
      const r = await dialog.showSaveDialog(main!, { defaultPath: basename(defaultName), filters: [{ name: 'PDF', extensions: ['pdf'] }] })
      if (r.canceled || !r.filePath) return null
      const pdf = await e.sender.printToPDF({ pageSize: 'A4', printBackground: true, preferCSSPageSize: true })
      writeFileSync(r.filePath, pdf, { mode: 0o600 })
      secLog('export.saved', { ext: 'pdf' })
      return r.filePath
    },
    [needsPrivate]
  )

  handle('theme:system', [], () => (nativeTheme.shouldUseDarkColors ? 'dark' : 'light'))
  // Windows: titelradens knappar följer appens tema (ljust eller mörkt).
  handle('theme:window', [v.literal('light', 'dark')], (_e, t: 'light' | 'dark') => {
    if (isWin && main && !main.isDestroyed()) main.setTitleBarOverlay({ color: '#00000000', symbolColor: t === 'dark' ? '#E8EAED' : '#1F2328', height: 52 })
  })
  nativeTheme.on('updated', () => mainWc()?.send('theme:changed', nativeTheme.shouldUseDarkColors ? 'dark' : 'light'))

  registerMinPension(() => main, [needsPrivate])
  registerAttachments(() => main)
  registerClaude(() => main, { use: [needsUnlocked], manage: [needsUnlocked] })
  registerEnableBanking(
    () => main,
    () => {
      // Varje användare har sin egen nyckel.
      const who = activeProfile()
      if (!who) return null
      try {
        return readSecret(profileKey(who), 'eb-key', who, 64 * 1024)
      } catch {
        secLog('key.read-failed', { kind: 'enable-banking' })
        return null
      }
    },
    [needsPrivate]
  )
}

app.whenReady().then(async () => {
  app.setName('Saldo')
  hardenAllContents()
  // Huvudnyckeln läses (eller skapas) och äldre filer migreras innan gränssnittet kan anropa main.
  await initVault()
  await migrateLegacyFiles()
  serveApp(join(__dirname, '../renderer'))
  registerCore()
  startIdleWatch()
  setMenu()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('second-instance', () => {
  if (main) {
    if (main.isMinimized()) main.restore()
    main.focus()
  }
})

app.on('window-all-closed', () => {
  if (!isMac) app.quit()
})
