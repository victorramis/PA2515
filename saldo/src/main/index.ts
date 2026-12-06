import { app, BrowserWindow, dialog, ipcMain, nativeTheme, safeStorage, shell, systemPreferences } from 'electron'
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, basename, dirname } from 'node:path'
import { activeProfile, profileKey, registerProfiles } from './profiles'
import { registerMinPension } from './minpension'
import { registerEnableBanking } from './enablebanking'
import { registerClaude } from './claude'

const isMac = process.platform === 'darwin'
const dataDir = () => app.getPath('userData')

function encrypt(text: string): Buffer {
  if (safeStorage.isEncryptionAvailable()) return Buffer.concat([Buffer.from('ENC1'), safeStorage.encryptString(text)])
  return Buffer.from(text, 'utf8')
}
function decrypt(buf: Buffer): string {
  if (buf.subarray(0, 4).toString() === 'ENC1') return safeStorage.decryptString(buf.subarray(4))
  return buf.toString('utf8')
}

let main: BrowserWindow | null = null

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
    vibrancy: isMac ? 'sidebar' : undefined,
    visualEffectState: 'followWindow',
    backgroundColor: isMac ? '#00000000' : nativeTheme.shouldUseDarkColors ? '#15171A' : '#F4F5F6',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: false,
      nodeIntegration: false
    }
  })
  main.on('ready-to-show', () => main?.show())
  main.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })
  if (process.env.ELECTRON_RENDERER_URL) main.loadURL(process.env.ELECTRON_RENDERER_URL)
  else main.loadFile(join(__dirname, '../renderer/index.html'))
}

registerProfiles(decrypt, encrypt)

ipcMain.handle('key:import', async () => {
  const r = await dialog.showOpenDialog(main!, {
    title: 'Importera Enable Banking-nyckel',
    filters: [{ name: 'Privat nyckel', extensions: ['pem', 'key'] }],
    properties: ['openFile']
  })
  if (r.canceled || !r.filePaths[0]) return null
  const pem = readFileSync(r.filePaths[0], 'utf8')
  if (!pem.includes('PRIVATE KEY')) throw new Error('Filen innehåller ingen privat nyckel.')
  // Nyckeln lagras krypterad och lämnar aldrig main-processen. JWT för Enable Banking signeras här.
  const who = activeProfile()
  if (!who) throw new Error('Ingen användare är vald.')
  mkdirSync(dirname(profileKey(who)), { recursive: true })
  writeFileSync(profileKey(who), encrypt(pem))
  // Enable Banking döper nyckelfilen efter applikationens id: aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.pem
  const appId = basename(r.filePaths[0]).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0] ?? null
  return { fileName: basename(r.filePaths[0]), importedAt: new Date().toISOString().slice(0, 10), appId }
})

registerMinPension(() => main)
registerClaude(() => main, decrypt, encrypt)
registerEnableBanking(
  () => main,
  () => {
    // Varje användare har sin egen nyckel.
    const who = activeProfile()
    if (!who || !existsSync(profileKey(who))) return null
    try {
      return decrypt(readFileSync(profileKey(who)))
    } catch {
      return null
    }
  }
)

ipcMain.handle('touchid:can', () => isMac && systemPreferences.canPromptTouchID())
ipcMain.handle('touchid:prompt', async (_e, reason: string, strict?: boolean) => {
  if (!isMac || !systemPreferences.canPromptTouchID()) return !strict
  try {
    await systemPreferences.promptTouchID(reason)
    return true
  } catch {
    return false
  }
})

ipcMain.handle('file:save', async (_e, defaultName: string, content: string) => {
  const r = await dialog.showSaveDialog(main!, { defaultPath: defaultName })
  if (r.canceled || !r.filePath) return null
  writeFileSync(r.filePath, content, 'utf8')
  return r.filePath
})

ipcMain.handle('file:pick', async (_e, extensions: string[]) => {
  const r = await dialog.showOpenDialog(main!, { filters: [{ name: 'Filer', extensions }], properties: ['openFile'] })
  if (r.canceled || !r.filePaths[0]) return null
  const buf = readFileSync(r.filePaths[0])
  return { name: basename(r.filePaths[0]), data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) }
})

ipcMain.handle('theme:system', () => (nativeTheme.shouldUseDarkColors ? 'dark' : 'light'))
nativeTheme.on('updated', () => {
  main?.webContents.send('theme:changed', nativeTheme.shouldUseDarkColors ? 'dark' : 'light')
})

app.whenReady().then(() => {
  app.setName('Saldo')
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (!isMac) app.quit()
})
