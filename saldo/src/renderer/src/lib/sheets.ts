import * as XLSX from 'xlsx'

/**
 * Excel-filer tolkas med SheetJS (xlsx 0.18.5 från npm). Den versionen har kända sårbarheter vid läsning
 * av manipulerade filer (prototypförorening CVE-2023-30533, ReDoS CVE-2024-22363) och rättade versioner
 * finns inte på npm. Därför läses filer i gränssnittet i en egen Web Worker:
 * - en förorenad prototyp stannar i workerns egen JavaScript-miljö, som avslutas efter varje fil,
 * - resultatet kopieras ut som rena data (structured clone, inga prototyper eller funktioner),
 * - tar tolkningen för lång tid (ReDoS) avslutas workern.
 */

export interface Sheets {
  names: string[]
  /** Rader per blad: råvärden, tomma celler som null, tomma rader med. */
  rows: Record<string, unknown[][]>
}

export const MAX_EXCEL_BYTES = 50 * 1024 * 1024
const TIMEOUT_MS = 20_000

/** Synkron variant (tester och miljöer utan Worker). */
export function sheetsFromData(data: ArrayBuffer): Sheets {
  const wb = XLSX.read(data, { type: 'array', cellDates: true })
  const rows: Record<string, unknown[][]> = Object.create(null)
  for (const n of wb.SheetNames) rows[n] = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[n], { header: 1, raw: true, defval: null, blankrows: true })
  return { names: [...wb.SheetNames], rows }
}

/** Läser en Excel-fil isolerat i en Worker med tidsgräns. */
export function readSheets(data: ArrayBuffer): Promise<Sheets> {
  if (data.byteLength > MAX_EXCEL_BYTES) return Promise.reject(new Error('Filen är för stor (högst 50 MB).'))
  if (typeof Worker === 'undefined') return Promise.resolve(sheetsFromData(data))
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./sheets.worker.ts', import.meta.url), { type: 'module' })
    const t = setTimeout(() => {
      w.terminate()
      reject(new Error('Filen tog för lång tid att läsa och stoppades.'))
    }, TIMEOUT_MS)
    const done = () => {
      clearTimeout(t)
      w.terminate()
    }
    w.onmessage = (e: MessageEvent<{ ok: true; sheets: Sheets } | { ok: false; error: string }>) => {
      done()
      const m = e.data
      if (m && m.ok === true && Array.isArray(m.sheets?.names)) {
        const rows: Record<string, unknown[][]> = Object.create(null)
        for (const n of m.sheets.names) rows[n] = Array.isArray(m.sheets.rows[n]) ? m.sheets.rows[n] : []
        resolve({ names: m.sheets.names.map(String), rows })
      } else reject(new Error(m && m.ok === false ? m.error : 'Filen kunde inte läsas.'))
    }
    w.onerror = () => {
      done()
      reject(new Error('Filen kunde inte läsas.'))
    }
    w.postMessage(data.slice(0))
  })
}
