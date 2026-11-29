import { parseDate, type ParsedFile } from './importer'
import { parseAmount } from './format'

/**
 * Kontoutdrag som PDF → samma tabell som en CSV-fil (Datum, Beskrivning, Belopp, Saldo …).
 * Texten i PDF:en har positioner men inga kolumner, så raderna och kolumnerna byggs upp
 * från x/y-koordinater. Fungerar för vanliga svenska kontoutdrag där varje transaktion
 * börjar med ett datum och har ett eller flera belopp till höger.
 */

export interface PdfItem {
  str: string
  x: number
  y: number
  w: number
  h: number
}
export interface PdfCell {
  text: string
  x0: number
  x1: number
}
export interface PdfLine {
  page: number
  y: number
  h: number
  cells: PdfCell[]
}

/** Grupperar textbitar till rader (samma y) och celler (små mellanrum). */
export function linesFromItems(pages: PdfItem[][]): PdfLine[] {
  const out: PdfLine[] = []
  pages.forEach((items, pi) => {
    const rows: { y: number; h: number; items: PdfItem[] }[] = []
    for (const it of items) {
      if (!it.str.trim()) continue // mellanslag kan vara breda (kolumnavstånd) och slår annars ihop kolumner
      const r = rows.find((x) => Math.abs(x.y - it.y) <= Math.max(2, it.h * 0.3))
      if (r) r.items.push(it)
      else rows.push({ y: it.y, h: it.h, items: [it] })
    }
    rows.sort((a, b) => b.y - a.y) // PDF:ens y växer uppåt
    for (const r of rows) {
      const its = r.items.sort((a, b) => a.x - b.x)
      const cells: PdfCell[] = []
      for (const it of its) {
        const last = cells[cells.length - 1]
        const gap = last ? it.x - last.x1 : Infinity
        if (last && gap <= Math.max(6, r.h * 0.9)) {
          last.text += (gap > r.h * 0.2 && !last.text.endsWith(' ') && !it.str.startsWith(' ') ? ' ' : '') + it.str
          last.x1 = Math.max(last.x1, it.x + it.w)
        } else if (it.str.trim()) cells.push({ text: it.str, x0: it.x, x1: it.x + it.w })
      }
      cells.forEach((c) => (c.text = c.text.replace(/\s+/g, ' ').trim()))
      const kept = cells.filter((c) => c.text)
      if (kept.length) out.push({ page: pi + 1, y: r.y, h: r.h, cells: kept })
    }
  })
  return out
}

const DATE_RE = /^(\d{4}-\d{2}-\d{2}|\d{4}\.\d{2}\.\d{2}|\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{6}|\d{8})$/
const AMOUNT_RE = /^[(]?[−–+-]?\s*\d{1,3}(?:[   .']?\d{3})*[.,]\d{2}\)?\s*(?:kr|sek)?\s*-?$/i
export const isPdfDate = (s: string) => DATE_RE.test(s.trim()) && parseDate(s.trim()) !== null
export const isPdfAmount = (s: string) => AMOUNT_RE.test(s.trim()) && parseAmount(s) !== null

const HEAD_RE = /^(datum|bokf|bokföringsdag|transaktionsdag|valutadag|reskontradatum|transaktion|text|beskrivning|specifikation|meddelande|händelse|mottagare|belopp|saldo|behållning|insättning(ar)?|uttag|debet|kredit|in|ut|amount|balance|date|description)\b/i
const OUT_RE = /^(uttag|debet|ut|belastning|withdrawal|debit)/i
const IN_RE = /^(insättning|kredit|in|deposit|credit)/i

export interface PdfStatement {
  file: ParsedFile
  bank: string
  accountNo: string | null
  /** Hur många rader där saldot stämmer med föregående rad plus beloppet. */
  balanceCheck: { ok: number; of: number } | null
}

/** Bygger en tabell från PDF-raderna. Kastar fel om inga transaktioner hittas. */
export function statementFromLines(fileName: string, lines: PdfLine[]): PdfStatement {
  const isTx = (l: PdfLine) => isPdfDate(l.cells[0].text) && l.cells.slice(1).some((c) => isPdfAmount(c.text))
  const tx = lines.filter(isTx)
  if (!tx.length) throw new Error(`Hittade inga transaktioner i ”${fileName}”. Saldo läser PDF-kontoutdrag där varje rad börjar med ett datum och har ett belopp. Skannade (bild-)PDF:er går inte att läsa – exportera i så fall CSV från banken.`)

  // Rubrikrader: ingen datumrad, minst två celler som ser ut som kolumnrubriker.
  const heads = lines.filter((l) => !isTx(l) && l.cells.length >= 2 && l.cells.filter((c) => HEAD_RE.test(c.text)).length >= 2)

  // Beloppskolumner: varje beloppscell knyts till närmaste rubrik (eller klustras på x).
  type Col = { name: string; x0: number; x1: number }
  const cols: Col[] = []
  const head = heads[0]
  if (head) {
    for (const c of head.cells) if (!/^(datum|bokf|transaktionsdag|date)/i.test(c.text) && !/^(transaktion|text|beskrivning|specifikation|meddelande|händelse|mottagare|description)/i.test(c.text)) cols.push({ name: cap(c.text), x0: c.x0, x1: c.x1 })
  }
  const colFor = (c: PdfCell): number => {
    const mid = (c.x0 + c.x1) / 2
    let best = -1
    let bd = Infinity
    cols.forEach((k, i) => {
      // Rubriker kan vara vänster- eller högerjusterade: jämför med båda kanterna.
      const d = Math.min(Math.abs(k.x0 - c.x0), Math.abs(k.x1 - c.x1), Math.abs((k.x0 + k.x1) / 2 - mid))
      if (d < bd) {
        bd = d
        best = i
      }
    })
    if (best >= 0 && bd < 60) return best
    cols.push({ name: '', x0: c.x0, x1: c.x1 })
    return cols.length - 1
  }

  type Row = { date: string; desc: string[]; amounts: Map<number, string>; line: PdfLine; descX1: number }
  const rows: Row[] = []
  let prev: Row | null = null
  for (const l of lines) {
    if (isTx(l)) {
      const [d, ...rest] = l.cells
      const r: Row = { date: parseDate(d.text)!, desc: [], amounts: new Map(), line: l, descX1: 0 }
      for (const c of rest) {
        if (isPdfAmount(c.text)) r.amounts.set(colFor(c), c.text)
        else if (!isPdfDate(c.text)) {
          r.desc.push(c.text)
          r.descX1 = Math.max(r.descX1, c.x1)
        }
      }
      rows.push(r)
      prev = r
      continue
    }
    // Fortsättning på beskrivningen (radbruten text direkt under, i beskrivningskolumnen).
    if (
      prev &&
      l.page === prev.line.page &&
      prev.line.y - l.y < prev.line.h * 1.8 &&
      l.cells.every((c) => !isPdfAmount(c.text)) &&
      l.cells[0].x0 > prev.line.cells[0].x1 &&
      l.cells[l.cells.length - 1].x1 <= Math.max(prev.descX1 + 40, l.cells[0].x0 + 1)
    ) {
      prev.desc.push(l.cells.map((c) => c.text).join(' '))
      prev.line = { ...prev.line, y: l.y }
      continue
    }
    prev = null
  }

  // Namnge kolumner utan rubrik: sista är saldo om alla rader har två belopp.
  const used = [...new Set(rows.flatMap((r) => [...r.amounts.keys()]))].sort((a, b) => cols[a].x0 - cols[b].x0)
  used.forEach((i, k) => {
    if (!cols[i].name) cols[i].name = used.length > 1 && k === used.length - 1 ? 'Saldo' : k === 0 ? 'Belopp' : `Belopp ${k + 1}`
  })

  // Separata uttags- och insättningskolumner slås ihop till ett belopp med tecken.
  const outCol = used.find((i) => OUT_RE.test(cols[i].name))
  const inCol = used.find((i) => IN_RE.test(cols[i].name))
  const split = outCol !== undefined && inCol !== undefined
  const amountCols = split ? used.filter((i) => i !== outCol && i !== inCol) : used
  const headers = ['Datum', 'Beskrivning', ...(split ? ['Belopp'] : []), ...amountCols.map((i) => cols[i].name)]
  const table = rows.map((r) => {
    const base = [r.date, r.desc.join(' ').replace(/\s+/g, ' ').trim()]
    if (split) {
      const o = parseAmount(r.amounts.get(outCol!) ?? '')
      const n = parseAmount(r.amounts.get(inCol!) ?? '')
      const v = (n !== null ? Math.abs(n) : 0) - (o !== null ? Math.abs(o) : 0)
      base.push(o === null && n === null ? '' : v.toFixed(2).replace('.', ','))
    }
    return [...base, ...amountCols.map((i) => r.amounts.get(i) ?? '')]
  })

  // Saldokontroll: bekräftar att belopp och saldo lästs rätt.
  const bi = headers.findIndex((h) => /saldo|behållning|balance/i.test(h))
  const ai = headers.findIndex((h, i) => i > 1 && i !== bi)
  let balanceCheck: PdfStatement['balanceCheck'] = null
  if (bi > 1 && ai > 1 && table.length > 1) {
    const val = (r: string[], i: number) => parseAmount(r[i] ?? '')
    const desc = table[0][0] >= table[table.length - 1][0]
    let ok = 0
    for (let k = 1; k < table.length; k++) {
      const [older, newer] = desc ? [table[k], table[k - 1]] : [table[k - 1], table[k]]
      const ob = val(older, bi)
      const nb = val(newer, bi)
      const na = val(newer, ai)
      if (ob !== null && nb !== null && na !== null && Math.abs(ob + na - nb) < 0.011) ok++
    }
    balanceCheck = { ok, of: table.length - 1 }
  }

  const all = lines.map((l) => l.cells.map((c) => c.text).join(' '))
  const accountNo = all.map((t) => /(?:konto(?:nummer|nr)?|clearing- och kontonummer|account(?: number)?)\.?:?\s*([\d][\d -]{5,}\d)/i.exec(t)?.[1]).find(Boolean)?.replace(/\s+/g, ' ').trim() ?? null
  const first = lines.find((l) => l.page === 1)
  const bank = first?.cells[0].text ?? ''

  const file: ParsedFile = { fileName, kind: 'pdf', headerRow: 1, headers, rows: table }
  return { file, bank, accountNo, balanceCheck }
}

/** Saldo där kontot börjar, före den äldsta raden (för nya konton). */
export function openingFrom(st: PdfStatement): number | null {
  const h = st.file.headers
  const bi = h.findIndex((x) => /saldo|behållning|balance/i.test(x))
  const ai = h.findIndex((x, i) => i > 1 && i !== bi)
  const t = st.file.rows
  if (bi < 0 || ai < 0 || !t.length) return null
  const oldest = t[0][0] >= t[t.length - 1][0] ? t[t.length - 1] : t[0]
  const b = parseAmount(oldest[bi])
  const a = parseAmount(oldest[ai])
  return b === null || a === null ? null : Math.round((b - a) * 100) / 100
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Läser text och positioner ur en PDF (pdf.js). Bara i appen/webbläsaren. */
export async function readPdfItems(data: ArrayBuffer): Promise<PdfItem[][]> {
  const pdfjs = await import('pdfjs-dist')
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = worker
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data.slice(0)) }).promise
  const pages: PdfItem[][] = []
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent()
    pages.push(
      tc.items.flatMap((it) =>
        'str' in it ? [{ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: it.height || Math.abs(it.transform[3]) }] : []
      )
    )
  }
  await doc.destroy()
  return pages
}

export async function parsePdfStatement(fileName: string, data: ArrayBuffer): Promise<PdfStatement> {
  let pages: PdfItem[][]
  try {
    pages = await readPdfItems(data)
  } catch (e) {
    const m = (e as Error).message || ''
    throw new Error(/password/i.test(m) ? `”${fileName}” är lösenordsskyddad. Spara en kopia utan lösenord och försök igen.` : `Kunde inte läsa ”${fileName}” som PDF.`)
  }
  return statementFromLines(fileName, linesFromItems(pages))
}
