import { describe, expect, it } from 'vitest'
import { detect } from './importer'
import { linesFromItems, openingFrom, statementFromLines, type PdfItem } from './pdf-statement'

/** Bygger textbitar som pdf.js ger dem: ord för ord, ibland uppdelade och med breda mellanslag. */
function row(y: number, cells: [string, number][]): PdfItem[] {
  return cells.flatMap(([s, x], i) => {
    const parts: PdfItem[] = []
    let cx = x
    // Dela upp i ord + delbitar (kerning) som i riktiga PDF:er.
    for (const w of s.split(' ')) {
      const half = Math.ceil(w.length / 2)
      parts.push({ str: w.slice(0, half), x: cx, y, w: half * 5, h: 9 })
      parts.push({ str: w.slice(half), x: cx + half * 5, y, w: (w.length - half) * 5, h: 9 })
      parts.push({ str: ' ', x: cx + w.length * 5, y, w: 3, h: 9 })
      cx += w.length * 5 + 3
    }
    // Brett mellanslag fram till nästa kolumn.
    if (i < cells.length - 1) parts.push({ str: ' ', x: cx, y, w: cells[i + 1][1] - cx, h: 9 })
    return parts
  })
}

describe('PDF-kontoutdrag', () => {
  it('läser datum, beskrivning, belopp och saldo över flera sidor', () => {
    const p1 = [
      ...row(800, [['Exempelbanken AB', 57], ['Kontoutdrag', 298]]),
      ...row(700, [['Kontonummer:', 298], ['9999-1234567', 450]]),
      ...row(600, [['Datum', 85], ['Transaktion', 170], ['Belopp', 340], ['Saldo', 485]]),
      ...row(580, [['2026-10-31', 85], ['Ränta', 170], ['3,11 kr', 340], ['2 924,33 kr', 455]]),
      ...row(560, [['2026-10-31', 85], ['Systembolaget', 170], ['−109,50 kr', 340], ['2 921,22 kr', 455]]),
      ...row(540, [['2026-10-29', 85], ['Insättning med Swish', 170], ['2 100,00 kr', 340], ['3 030,72 kr', 455]]),
      ...row(60, [['Telefon', 230], ['08 123 45 67', 230], ['Sida 1/2', 500]])
    ]
    const p2 = [
      ...row(600, [['Datum', 85], ['Transaktion', 170], ['Belopp', 340], ['Saldo', 485]]),
      ...row(580, [['2026-10-29', 85], ['APOTEA.SE', 170], ['−592,00 kr', 340], ['930,72 kr', 465]])
    ]
    const st = statementFromLines('utdrag.pdf', linesFromItems([p1, p2]))
    expect(st.file.kind).toBe('pdf')
    expect(st.file.headers).toEqual(['Datum', 'Beskrivning', 'Belopp', 'Saldo'])
    expect(st.file.rows).toEqual([
      ['2026-10-31', 'Ränta', '3,11 kr', '2 924,33 kr'],
      ['2026-10-31', 'Systembolaget', '−109,50 kr', '2 921,22 kr'],
      ['2026-10-29', 'Insättning med Swish', '2 100,00 kr', '3 030,72 kr'],
      ['2026-10-29', 'APOTEA.SE', '−592,00 kr', '930,72 kr']
    ])
    expect(st.bank).toBe('Exempelbanken AB')
    expect(st.accountNo).toBe('9999-1234567')
    expect(st.balanceCheck).toEqual({ ok: 3, of: 3 })
    expect(openingFrom(st)).toBe(1522.72)
    // Samma kolumntolkning som för CSV: köp är minus.
    const det = detect(st.file)
    expect(det.mapping).toEqual({ date: 0, description: 1, amount: 2, balance: 3 })
    expect(det.signPlus).toBe(false)
  })

  it('slår ihop uttag och insättning till ett belopp och läser radbrutna beskrivningar', () => {
    const p = [
      ...row(600, [['Bokföringsdag', 60], ['Text', 140], ['Uttag', 330], ['Insättning', 400], ['Saldo', 490]]),
      ...row(580, [['2026-03-02', 60], ['KORTKÖP ICA', 140], ['250,00', 330], ['9 750,00', 480]]),
      ...row(569, [['NARA VALLENTUNA', 140]]),
      ...row(550, [['2026-03-01', 60], ['LÖN', 140], ['10 000,00', 400], ['10 000,00', 480]])
    ]
    const st = statementFromLines('seb.pdf', linesFromItems([p]))
    expect(st.file.headers).toEqual(['Datum', 'Beskrivning', 'Belopp', 'Saldo'])
    expect(st.file.rows[0]).toEqual(['2026-03-02', 'KORTKÖP ICA NARA VALLENTUNA', '-250,00', '9 750,00'])
    expect(st.file.rows[1]).toEqual(['2026-03-01', 'LÖN', '10000,00', '10 000,00'])
    expect(st.balanceCheck).toEqual({ ok: 1, of: 1 })
  })

  it('ger ett begripligt fel när inget går att läsa', () => {
    expect(() => statementFromLines('skannad.pdf', linesFromItems([[]]))).toThrow(/Hittade inga transaktioner/)
  })
})
