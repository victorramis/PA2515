import { app, dialog, type BrowserWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { needsPrivate, needsUnlocked, reauth } from './auth'
import { ATTACHMENT_EXTENSIONS, ATTACHMENT_ID, cleanName, MAX_ATTACHMENT_BYTES, sniffMime } from './attachments-core'
import { vault } from './keystore'
import { activeProfile } from './profiles'
import { secLog } from './seclog'
import { handle } from './security'
import { v } from './validate'
import { atomicWrite, safeRead, VaultError } from './vault'

/**
 * Bilagor till transaktioner (kvitton, fakturor).
 *
 * Filerna lagras krypterade (AES-256-GCM, egen nyckel per fil härledd ur huvudnyckeln) i
 * <userData>/profiles/<profil>-files/<id>.bin. Ägaren i AAD är "<profil>:<id>", så en fil kan inte
 * flyttas till en annan användare eller byta plats med en annan bilaga utan att det upptäcks.
 * Gränssnittet väljer aldrig sökvägar: main visar dialogerna själv. Filtypen avgörs av innehållet.
 * Bilagor som inte längre hör till någon transaktion tas bort när användaren öppnas (prune).
 */

const safe = (id: string) => id.replace(/[^a-zA-Z0-9-]/g, '')
export const filesDir = (pid: string) => join(app.getPath('userData'), 'profiles', `${safe(pid)}-files`)
const fileOf = (pid: string, id: string) => join(filesDir(pid), `${id}.bin`)
const owner = (pid: string, id: string) => `${pid}:${id}`

function readPlain(pid: string, id: string): Buffer {
  const blob = safeRead(fileOf(pid, id), MAX_ATTACHMENT_BYTES + 1024)
  if (!blob) throw new Error('Bilagan finns inte längre.')
  try {
    return vault().open(blob, 'attachment', owner(pid, id))
  } catch (e) {
    secLog('attachment.integrity-failed', {})
    throw new Error(e instanceof VaultError ? 'Bilagan kunde inte verifieras (ändrad eller skadad).' : 'Bilagan kunde inte läsas.')
  }
}

export function removeAllAttachments(pid: string) {
  rmSync(filesDir(pid), { recursive: true, force: true })
}

export function registerAttachments(getMain: () => BrowserWindow | null) {
  const id = v.string({ max: 36, pattern: ATTACHMENT_ID })

  handle(
    'attach:add',
    [],
    async () => {
      const pid = activeProfile()!
      const win = getMain()
      const opts = { title: 'Bifoga kvitto eller fil', filters: [{ name: 'PDF eller bild', extensions: ATTACHMENT_EXTENSIONS }], properties: ['openFile' as const] }
      const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
      if (r.canceled || !r.filePaths[0]) return null
      let buf: Buffer | null
      try {
        buf = safeRead(r.filePaths[0], MAX_ATTACHMENT_BYTES)
      } catch (e) {
        throw new Error(e instanceof VaultError && e.code === 'too-large' ? 'Filen är större än 15 MB.' : 'Filen kunde inte läsas.')
      }
      if (!buf?.length) throw new Error('Filen är tom.')
      const mime = sniffMime(buf)
      if (!mime) {
        secLog('attachment.rejected-type', {})
        throw new Error('Filen är inte en PDF eller bild (PNG, JPEG eller WebP).')
      }
      const aid = randomUUID()
      atomicWrite(fileOf(pid, aid), vault().seal(buf, 'attachment', owner(pid, aid)))
      secLog('attachment.added', { mime })
      return { id: aid, name: cleanName(basename(r.filePaths[0])), mime, size: buf.length, addedAt: new Date().toISOString().slice(0, 10) }
    },
    [needsPrivate]
  )

  handle(
    'attach:read',
    [id],
    (_e, aid: string) => {
      const plain = readPlain(activeProfile()!, aid)
      const mime = sniffMime(plain)
      if (!mime) throw new Error('Okänd filtyp.')
      return { mime, data: plain.buffer.slice(plain.byteOffset, plain.byteOffset + plain.byteLength) }
    },
    [needsPrivate]
  )

  handle(
    'attach:save',
    [id, v.string({ min: 1, max: 200 })],
    async (_e, aid: string, name: string) => {
      const pid = activeProfile()!
      await reauth(pid, 'spara bilagan')
      const plain = readPlain(pid, aid)
      const win = getMain()
      const opts = { defaultPath: cleanName(name) }
      const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
      if (r.canceled || !r.filePath) return null
      writeFileSync(r.filePath, plain, { mode: 0o600 })
      secLog('attachment.exported', {})
      return r.filePath
    },
    [needsPrivate]
  )

  /** Tar bort bilagor som ingen transaktion längre pekar på (anropas när användaren öppnats). */
  handle(
    'attach:prune',
    [v.array(id, { max: 50000 })],
    (_e, keep: string[]) => {
      const dir = filesDir(activeProfile()!)
      if (!existsSync(dir)) return 0
      const set = new Set(keep)
      let removed = 0
      for (const f of readdirSync(dir)) {
        const m = f.match(/^([0-9a-f-]{36})\.bin(\.tmp-[0-9a-f]+)?$/)
        if (!m) continue
        if (set.has(m[1]) && !m[2]) continue
        rmSync(join(dir, f), { force: true })
        removed++
      }
      if (removed) secLog('attachment.pruned', { count: removed })
      return removed
    },
    [needsUnlocked]
  )
}
