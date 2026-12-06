import * as XLSX from 'xlsx'
import type { CatIndex } from './analytics'
import { autoCategorize } from './categorize'
import { isoDate, monthKey, shiftMonth } from './format'
import { entries, settle, type Household, type HouseholdItem, type Split, type Who } from './household'
import type { AppData } from './types'
import { uid } from './utils'

/**
 * Läser ett Excel-underlag för gemensam ekonomi av typen ”Kostnader 2026”:
 *  - bladet Översikt: boendekostnader per månad (en rad per kostnad, en kolumn per månad), summor per
 *    grupp (kort, sambons utlägg, sambons privata, extraordinärt 50/50), vad som ska betalas, och
 *    inkomsterna efter skatt med vilken månad de gäller från.
 *  - ett blad per månad (Januari, Februari …) med de enskilda köpen under rubriker som ”Alex Amex”,
 *    ”Kims kort/konto”, ”Kim privat” och ”Extraordinärt 50/50”.
 *
 * Varje grupp stäms av mot Översikt-bladet. Skiljer de enskilda köpen sig från summan där läggs en
 * justeringsrad till, så att månadens avräkning blir exakt densamma som i Excel.
 */

export type Group = 'amex' | 'me' | 'partner' | 'partnerPrivate' | 'half'

export interface ExcelItem extends Omit<HouseholdItem, 'id' | 'categoryId'> {
  categoryId: string | null
  group: Group | 'boende'
  /** Rubriken i Excel som köpet stod under, t.ex. ”Alex Amex”. */
  section: string
  /** Justering mot Översikt-bladets summa (inte ett enskilt köp). */
  adjustment?: boolean
}

export interface ExcelMonth {
  month: string // 2026-03
  items: ExcelItem[]
  /** Raden ”Betala” i Översikt: vad sambon skulle betala enligt Excel. */
  excelPay: number | null
}

export interface ExcelHousehold {
  year: number
  myName: string
  partnerName: string
  incomes: { who: Who; from: string; amount: number }[]
  months: ExcelMonth[]
}

const MONTHS = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december']
const monthIndex = (s: unknown) => (typeof s === 'string' ? MONTHS.indexOf(s.trim().toLowerCase()) : -1)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const pad = (n: number) => String(n).padStart(2, '0')
const lastDay = (m: string) => `${m}-${pad(new Date(Number(m.slice(0, 4)), Number(m.slice(5)), 0).getDate())}`

type Row = unknown[]

function rows(wb: XLSX.WorkBook, name: string): Row[] {
  const ws = wb.Sheets[name]
  return ws ? XLSX.utils.sheet_to_json<Row>(ws, { header: 1, raw: true, defval: null, blankrows: true }) : []
}

/** Datum i en cell: Date, ISO-text, M/D/ÅÅÅÅ (Amex) eller D/M/ÅÅÅÅ. */
function cellDate(v: unknown): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return isoDate(new Date(v.getTime() + 12 * 3600000))
  const s = str(v)
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (m) {
    const [a, b, y] = [Number(m[1]), Number(m[2]), m[3]]
    // Amex skriver månad först; går det inte är det dag först.
    if (a <= 12 && b <= 31) return `${y}-${pad(a)}-${pad(b)}`
    if (b <= 12) return `${y}-${pad(b)}-${pad(a)}`
  }
  return null
}

/** Köpet hör till bladets månad. Datum utanför månaden flyttas in och originaldatumet sparas i en anteckning. */
function placeInMonth(date: string | null, month: string): { date: string; note?: string } {
  if (!date) return { date: lastDay(month) }
  if (date.slice(0, 7) === month) return { date }
  // Excel har ibland tolkat 11/12 som 11 december i stället för 12 november.
  const swapped = `${date.slice(0, 4)}-${date.slice(8, 10)}-${date.slice(5, 7)}`
  if (swapped.slice(0, 7) === month && !Number.isNaN(new Date(swapped).getTime())) return { date: swapped }
  return { date: date < `${month}-01` ? `${month}-01` : lastDay(month), note: `Köpdatum ${date}` }
}

const isDateText = (s: string) => /^\d{1,4}[-/]\d{1,2}[-/]\d{1,4}$/.test(s)
const COLUMN_HEADS = /^(bokf\.?\s*datum|datum|date|transaktionsdatum)$/i

export function parseHouseholdWorkbook(data: ArrayBuffer): ExcelHousehold {
  const wb = XLSX.read(data, { type: 'array', cellDates: true })
  const ovName = wb.SheetNames.find((n) => /översikt/i.test(n))
  if (!ovName) throw new Error('Hittar inget blad som heter ”Översikt”. Underlaget behöver ett översiktsblad med kostnader per månad.')
  const ov = rows(wb, ovName)

  // Månadskolumner: raden med månadsnamn.
  const headIdx = ov.findIndex((r) => r.filter((c) => monthIndex(c) >= 0).length >= 3)
  if (headIdx < 0) throw new Error('Hittar inga månadsnamn (Januari, Februari …) i översiktsbladet.')
  const monthCols = new Map<number, number>() // kolumn → månad 1–12
  ov[headIdx].forEach((c, i) => monthIndex(c) >= 0 && monthCols.set(i, monthIndex(c) + 1))

  // Inkomster: ”Fördelning” + ”Fram till juni 2026”/”Fr. juni 2026” följt av ”Inkomst X efter skatt”.
  const names: string[] = []
  const incomes: { name: string; from: string; amount: number }[] = []
  let year = 0
  let from = ''
  for (const r of ov) {
    r.forEach((c, i) => {
      const s = str(c)
      if (/^fördelning$/i.test(s)) {
        const label = str(r[i + 1])
        const y = label.match(/(\d{4})/)
        if (y) year = year || Number(y[1])
        const mm = label.match(/fr(?:ån|\.)?\s+(\p{L}+)\s+(\d{4})/iu)
        if (/fram till/i.test(label)) from = `${y ? y[1] : '0000'}-01-01`
        else if (mm && monthIndex(mm[1]) >= 0) from = `${mm[2]}-${pad(monthIndex(mm[1]) + 1)}-01`
      }
      const inc = s.match(/^inkomst\s+(.+?)\s+efter skatt/i)
      const v = num(r[i + 1])
      if (inc && v !== null && from) {
        if (!names.includes(inc[1])) names.push(inc[1])
        incomes.push({ name: inc[1], from, amount: Math.round(v) })
      }
    })
  }
  if (names.length < 2) throw new Error('Hittar inte inkomsterna (”Inkomst … efter skatt”) för två personer i översiktsbladet.')
  const [me, partner] = names
  if (!year) year = new Date().getFullYear()
  const fixYear = (f: string) => (f.startsWith('0000') ? `${year}${f.slice(4)}` : f)
  const mk = (m: number) => `${year}-${pad(m)}`
  const paRe = new RegExp(`\\b${partner}`, 'i')

  // Rader i översikten, efter etikett (kolumnen före första månadskolumnen).
  const labelCol = Math.min(...monthCols.keys()) - 1
  const at = (re: RegExp, after = headIdx) => ov.findIndex((r, i) => i > after && re.test(str(r[labelCol])))
  const totalBoende = at(/^totalt boende/i)
  const totalMat = at(/^totalt mat/i)
  const value = (ri: number, m: number) => {
    if (ri < 0) return 0
    for (const [col, mm] of monthCols) if (mm === m) return num(ov[ri][col]) ?? 0
    return 0
  }

  // Grupp för en rad i översikten mellan ”Totalt boende” och ”Totalt mat och hushåll”.
  const sumRows: Record<Exclude<Group, 'half'>, number[]> = { amex: [], me: [], partner: [], partnerPrivate: [] }
  for (let i = totalBoende + 1; i < (totalMat > 0 ? totalMat : totalBoende + 1); i++) {
    const l = str(ov[i][labelCol])
    if (!l) continue
    if (paRe.test(l)) sumRows.partner.push(i)
    else if (/amex/i.test(l)) sumRows.amex.push(i)
    else sumRows.me.push(i)
  }
  const privRow = at(new RegExp(`^${partner}\\s+privat`, 'i'), totalMat)
  if (privRow >= 0) sumRows.partnerPrivate.push(privRow)
  const halfRow = at(/^extraordin/i, totalMat)
  const payRow = at(/^betala$/i, totalMat)

  const GROUP_LABEL: Record<Group, string> = { amex: `Amex ${me}`, me: `Övriga kort och konto ${me}`, partner: `${partner}s kort/konto`, partnerPrivate: `${partner} privat`, half: 'Extraordinärt 50/50' }
  const SPLIT: Record<Group, Split> = { amex: 'inkomst', me: 'inkomst', partner: 'inkomst', partnerPrivate: 'partner', half: 'lika' }
  const PAYER: Record<Group, Who> = { amex: 'me', me: 'me', partner: 'partner', partnerPrivate: 'me', half: 'me' }

  const groupOf = (header: string): Group => {
    if (/extraordin/i.test(header)) return 'half'
    if (paRe.test(header) && /privat/i.test(header)) return 'partnerPrivate'
    if (paRe.test(header) && /(utlägg|kort|konto)/i.test(header)) return 'partner'
    if (paRe.test(header)) return 'partnerPrivate' // t.ex. ”Present till Kims pappa”: köpt åt sambon
    if (/amex/i.test(header)) return 'amex'
    return 'me'
  }

  const months: ExcelMonth[] = []
  for (const m of [...new Set(monthCols.values())].sort((a, b) => a - b)) {
    const month = mk(m)
    const items: ExcelItem[] = []
    // Boendekostnader: en rad per kostnad.
    for (let i = headIdx + 1; i < totalBoende; i++) {
      const label = str(ov[i][labelCol])
      const v = value(i, m)
      if (!label || !v) continue
      items.push({ date: lastDay(month), description: label, amount: -round2(v), paidBy: 'me', split: 'inkomst', categoryId: boendeCategory(label), group: 'boende', section: 'Boende' })
    }
    // Enskilda köp från månadsbladet.
    const sheet = wb.SheetNames.find((n) => monthIndex(n) === m - 1)
    const found: ExcelItem[] = []
    if (sheet) {
      let group: Group | null = null
      let section = ''
      let lastDate: string | null = null
      for (const r of rows(wb, sheet)) {
        const a = r[0]
        const aStr = str(a)
        const b = str(r[1])
        const amount = num(r[4]) ?? num(r[3])
        if (aStr && !b && !isDateText(aStr) && !COLUMN_HEADS.test(aStr) && !(a instanceof Date)) {
          group = groupOf(aStr)
          section = aStr
          lastDate = null
          // Summa direkt på rubrikraden, t.ex. ”Kims kort/konto” med en formel som summerar köpen.
          if (amount) found.push({ ...placeInMonth(null, month), description: aStr, amount: -round2(amount), paidBy: PAYER[group], split: SPLIT[group], categoryId: null, group, section })
          continue
        }
        if (!group || !b || amount === null || COLUMN_HEADS.test(aStr)) continue
        const d: string | null = cellDate(a) ?? lastDate
        lastDate = d
        const placed = placeInMonth(d, month)
        found.push({ ...placed, description: b, amount: -round2(amount), paidBy: PAYER[group], split: SPLIT[group], categoryId: null, group, section })
      }
    }
    // Stäm av varje grupp mot översikten. Extraordinärt står där som sambons halva, köpen som hela beloppet.
    for (const g of ['amex', 'me', 'partner', 'partnerPrivate', 'half'] as Group[]) {
      const list = found.filter((x) => x.group === g)
      const target = g === 'half' ? value(halfRow, m) * 2 : sumRows[g as Exclude<Group, 'half'>].reduce((s, ri) => s + value(ri, m), 0)
      items.push(...list)
      const diff = round2(target + list.reduce((s, x) => s + x.amount, 0))
      if (Math.abs(diff) >= 0.01) {
        const desc = list.length ? `Justering mot Excel: ${GROUP_LABEL[g]}` : `${GROUP_LABEL[g]} (summa från Excel)`
        items.push({ date: lastDay(month), description: desc, amount: -diff, paidBy: PAYER[g], split: SPLIT[g], categoryId: null, group: g, section: GROUP_LABEL[g], note: list.length ? 'Skillnad mellan köpen och summan i översiktsbladet' : undefined, adjustment: true })
      }
    }
    if (!items.length) continue
    months.push({ month, items, excelPay: payRow >= 0 ? value(payRow, m) : null })
  }

  return {
    year,
    myName: me,
    partnerName: partner,
    incomes: incomes.map((i) => ({ who: i.name === me ? 'me' : 'partner', from: fixYear(i.from), amount: i.amount })),
    months
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** Boendekostnad → kategori i Saldos standardkategorier (finns den inte blir det ingen kategori). */
function boendeCategory(label: string): string | null {
  const l = label.toLowerCase()
  if (/bolån|ränta/.test(l)) return 'bolan'
  if (/el(nät|förbrukning)?\b|elnät|ström/.test(l)) return 'el'
  if (/vatten|sop|avfall/.test(l)) return 'va'
  if (/bil|trängsel|parkering|drivmedel/.test(l)) return 'bil'
  return 'boende'
}

/** Månaden efter den sista i underlaget: därifrån räknas dina egna transaktioner automatiskt. */
export function startAfter(x: ExcelHousehold): string {
  const last = x.months[x.months.length - 1]?.month
  return last ? `${shiftMonth(last, 1)}-01` : `${x.year + 1}-01-01`
}

/** Ser filen ut som ett underlag för gemensam ekonomi (översiktsblad + månadsblad) och inte ett kontoutdrag? */
export function isHouseholdWorkbook(data: ArrayBuffer): boolean {
  try {
    const wb = XLSX.read(data, { type: 'array', bookSheets: true })
    return wb.SheetNames.some((n) => /översikt/i.test(n)) && wb.SheetNames.filter((n) => monthIndex(n) >= 0).length >= 1
  } catch {
    return false
  }
}

export interface ExcelPlanOptions {
  fileName: string
  /** Månader till och med denna markeras som betalda (null: ingen). */
  paidThrough: string | null
  /** Ta bort det som redan finns i det gemensamma under underlagets månader. */
  replace: boolean
  /** Kategorier som delas automatiskt, om den gemensamma ekonomin startas nu. */
  autoCats: string[]
  today: string
  now: string
}

export interface ExcelPlanMonth {
  month: string
  count: number
  total: number
  /** Positivt: sambon betalar dig. */
  net: number
  excelPay: number | null
  paid: boolean
}

export interface ExcelPlan {
  household: Household
  importId: string
  itemCount: number
  months: ExcelPlanMonth[]
  /** Det som redan finns i det gemensamma under underlagets månader. */
  existing: { items: number; manual: number; auto: number }
  start: { from: string | null; to: string }
  created: boolean
}

/**
 * Räknar fram den gemensamma ekonomin efter inläsningen, utan att ändra något. Allt hamnar i
 * household: dina transaktioner, konton och kategorier rörs inte. Underlagets månader innehåller redan
 * dina gemensamma köp, så dina egna transaktioner delas automatiskt först från månaden efter.
 */
export function planExcelImport(d: AppData, ci: CatIndex, x: ExcelHousehold, o: ExcelPlanOptions): ExcelPlan {
  if (!x.months.length) throw new Error('Underlaget innehåller inga månader med kostnader.')
  const covered = new Set(x.months.map((m) => m.month))
  const first = `${x.months[0].month}-01`
  const last = lastDay(x.months[x.months.length - 1].month)
  const prev = d.household
  const h: Household = prev
    ? structuredClone(prev)
    : { myName: x.myName, partnerName: x.partnerName, start: startAfter(x), incomes: [], autoCats: o.autoCats, items: [], links: {}, imports: [], settled: {} }

  const before = prev ? entries(d, ci).filter((e) => covered.has(monthKey(e.date))) : []
  const existing = { items: before.filter((e) => e.itemId).length, manual: before.filter((e) => e.txId && !e.auto).length, auto: before.filter((e) => e.auto).length }

  // Dina transaktioner under underlagets månader finns redan med i Excel.
  const oldStart = prev?.start ?? null
  if (h.start < startAfter(x)) h.start = startAfter(x)

  // Inkomster: underlaget gäller för sina månader, det som lagts in efter det ligger kvar.
  h.incomes = h.incomes.filter((i) => i.from < first || i.from > last)
  for (const inc of [...x.incomes].sort((a, b) => (a.from < b.from ? -1 : 1))) {
    const cur = h.incomes.filter((i) => i.who === inc.who && i.from <= inc.from).sort((a, b) => (a.from < b.from ? 1 : -1))[0]
    if (cur?.amount === inc.amount) continue
    h.incomes.push({ id: uid('inc'), ...inc })
  }

  if (prev && o.replace) {
    const gone = new Set(h.items.filter((i) => covered.has(monthKey(i.date))).map((i) => i.id))
    h.items = h.items.filter((i) => !gone.has(i.id))
    h.imports.forEach((im) => (im.itemIds = im.itemIds.filter((id) => !gone.has(id))))
    h.imports = h.imports.filter((im) => im.itemIds.length > 0)
    for (const t of d.transactions) if (h.links[t.id]?.on === true && covered.has(monthKey(t.date))) delete h.links[t.id]
  }

  const importId = uid('imp')
  const ids: string[] = []
  for (const m of x.months) {
    for (const it of m.items) {
      let cat = it.categoryId && ci.byId.has(it.categoryId) ? it.categoryId : null
      if (!cat && it.group === 'boende' && ci.byId.has('boende')) cat = 'boende'
      if (!cat && !it.adjustment && it.group !== 'boende') cat = autoCategorize({ description: it.description, raw: it.description, accountId: '', amount: it.amount }, d).categoryId
      if (cat && !ci.byId.has(cat)) cat = null
      const item: HouseholdItem = { id: uid('g'), date: it.date, description: it.description, amount: it.amount, paidBy: it.paidBy, split: it.split, categoryId: cat, note: [it.section, it.note].filter(Boolean).join(' · '), importId }
      h.items.push(item)
      ids.push(item.id)
    }
  }
  h.imports.push({ id: importId, fileName: o.fileName, at: o.now, itemIds: ids, duplicates: 0, source: 'excel' })

  const after: AppData = { ...d, household: h }
  const months = x.months.map((m) => {
    const list = entries(after, ci, m.month)
    const s = settle(h, list)
    return { month: m.month, count: list.length, total: round2(s.total), net: round2(s.net), excelPay: m.excelPay, paid: !!o.paidThrough && m.month <= o.paidThrough }
  })
  for (const m of months) if (m.paid) h.settled[m.month] = { amount: m.net, date: o.today, via: 'excel' }

  return { household: h, importId, itemCount: ids.length, months, existing, start: { from: oldStart, to: h.start }, created: !prev }
}
