/**
 * Bilagor (kvitton): kontroller som inte behöver Electron, så att de kan testas.
 * Filtypen avgörs av innehållet (magiska byte), inte av filnamnet.
 */

export const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024
export const ATTACHMENT_EXTENSIONS = ['pdf', 'png', 'jpg', 'jpeg', 'webp']

export type AttachmentMime = 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp'

export function sniffMime(b: Buffer): AttachmentMime | null {
  if (b.length >= 5 && b.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf'
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b.length >= 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp'
  return null
}

/** Visningsnamn: bara filnamnet, utan styrtecken, högst 120 tecken. */
export function cleanName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? ''
  // eslint-disable-next-line no-control-regex
  return base.replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, '').slice(0, 120) || 'bilaga'
}

export const ATTACHMENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
