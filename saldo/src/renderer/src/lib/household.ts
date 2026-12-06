import type { CatIndex } from './analytics'
import { monthKey } from './format'
import type { AppData, Transaction } from './types'
import { uid } from './utils'

/**
 * Gemensam ekonomi med sambo. Kostnaderna delas efter inkomst efter skatt (eller 50/50, eller bärs av en
 * person), och varje månad räknas ut hur mycket den ena ska betala den andra.
 *
 * Det som delas kommer från två håll:
 *  - dina egna transaktioner: automatiskt via kategorier (från ett startdatum) eller markerade för hand.
 *    De länkas, inte kopieras, så kategori och belopp följer med om du ändrar dem. Tar du bort en sådan
 *    från det gemensamma ligger den kvar i din privata ekonomi.
 *  - poster som bara finns i den gemensamma delen: sambons importerade kort och konton, och manuella poster.
 *    De syns aldrig bland dina privata transaktioner.
 */

export type Who = 'me' | 'partner'
/** inkomst: efter inkomstkvoten den dagen · lika: 50/50 · me/partner: bärs helt av en person. */
export type Split = 'inkomst' | 'lika' | 'me' | 'partner'

export interface HouseholdItem {
  id: string
  date: string
  description: string
  /** Som transaktioner: negativt = kostnad, positivt = återbetalning. */
  amount: number
  paidBy: Who
  split: Split
  categoryId: string | null
  note?: string
  importId?: string
}

export interface Income {
  id: string
  who: Who
  /** Gäller från och med detta datum. */
  from: string
  /** Inkomst efter skatt per månad. */
  amount: number
}

export interface HouseholdImport {
  id: string
  fileName: string
  at: string
  /** Saknas för ett Excel-underlag, där båda har betalat. */
  paidBy?: Who
  itemIds: string[]
  duplicates: number
  /** excel: ett tidigare underlag för den gemensamma ekonomin (månadsöversikt), inte ett kontoutdrag. */
  source?: 'excel'
}

export interface Household {
  myName: string
  partnerName: string
  /** Dina transaktioner i autoCats delas från och med detta datum. */
  start: string
  incomes: Income[]
  /** Kategorier (huvud- eller underkategori) där dina transaktioner delas automatiskt. */
  autoCats: string[]
  items: HouseholdItem[]
  /**
   * Per egen transaktion: on=false borttagen ur det gemensamma, on=true tillagd för hand, utan on följer den
   * kategorireglerna. split ändrar fördelningen.
   */
  links: Record<string, { on?: boolean; split?: Split }>
  imports: HouseholdImport[]
  /** Avräknade månader: belopp som sambon betalade dig (negativt = du betalade sambon). */
  settled: Record<string, { amount: number; date: string; via?: 'excel' }>
}

export function newHousehold(o: { myName: string; partnerName: string; start: string; myIncome: number; partnerIncome: number; autoCats: string[] }): Household {
  return {
    myName: o.myName,
    partnerName: o.partnerName,
    start: o.start,
    incomes: [
      { id: uid('inc'), who: 'me', from: o.start, amount: o.myIncome },
      { id: uid('inc'), who: 'partner', from: o.start, amount: o.partnerIncome }
    ],
    autoCats: o.autoCats,
    items: [],
    links: {},
    imports: [],
    settled: {}
  }
}

/** Inkomst som gäller ett visst datum: senaste med from ≤ datum, annars den tidigaste som finns. */
export function incomeAt(h: Household, who: Who, date: string): number | null {
  const list = h.incomes.filter((i) => i.who === who).sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
  if (!list.length) return null
  let cur = list[0]
  for (const i of list) if (i.from <= date) cur = i
  return cur.amount
}

/** Andel av kostnaderna efter inkomst den dagen. Utan inkomster delas lika. */
export function incomeShares(h: Household, date: string): { me: number; partner: number } {
  const a = incomeAt(h, 'me', date) ?? 0
  const b = incomeAt(h, 'partner', date) ?? 0
  if (a + b <= 0) return { me: 0.5, partner: 0.5 }
  return { me: a / (a + b), partner: b / (a + b) }
}

export function splitShares(h: Household, split: Split, date: string): { me: number; partner: number } {
  if (split === 'lika') return { me: 0.5, partner: 0.5 }
  if (split === 'me') return { me: 1, partner: 0 }
  if (split === 'partner') return { me: 0, partner: 1 }
  return incomeShares(h, date)
}

/** En rad i det gemensamma: antingen en av dina transaktioner (txId) eller en gemensam post (itemId). */
export interface Entry {
  key: string
  date: string
  description: string
  amount: number
  paidBy: Who
  split: Split
  categoryId: string | null
  txId?: string
  itemId?: string
  /** Kom med via en kategori (inte markerad för hand). */
  auto?: boolean
  importId?: string
  note?: string
}

/** Kategorin eller dess huvudkategori finns i listan. */
function inCats(cats: Set<string>, id: string | null, ci: CatIndex): boolean {
  if (!id) return false
  return cats.has(id) || cats.has(ci.main(id)?.id ?? '')
}

/** Delas din transaktion? Ger fördelning och om det är via kategori, annars null. */
export function txShare(h: Household, t: Transaction, ci: CatIndex): { split: Split; auto: boolean } | null {
  const l = h.links[t.id]
  if (l?.on === false) return null
  if (l?.on === true) return { split: l.split ?? 'inkomst', auto: false }
  if (t.date < h.start || !inCats(new Set(h.autoCats), t.categoryId, ci)) return null
  if (ci.main(t.categoryId ?? '')?.type !== 'utgift') return null
  return { split: l?.split ?? 'inkomst', auto: true }
}

/** Alla gemensamma rader, valfritt för en månad, nyast först. */
export function entries(d: AppData, ci: CatIndex, month?: string): Entry[] {
  const h = d.household
  if (!h) return []
  const cats = new Set(h.autoCats)
  const out: Entry[] = []
  for (const t of d.transactions) {
    if (month && monthKey(t.date) !== month) continue
    const l = h.links[t.id]
    // Snabb väg: de flesta transaktioner varken är länkade eller i en delad kategori.
    if (!l && !inCats(cats, t.categoryId, ci)) continue
    const s = txShare(h, t, ci)
    if (!s) continue
    out.push({ key: `t:${t.id}`, date: t.date, description: t.description, amount: t.amount, paidBy: 'me', split: s.split, categoryId: t.categoryId, txId: t.id, auto: s.auto, note: t.note })
  }
  for (const i of h.items) {
    if (month && monthKey(i.date) !== month) continue
    out.push({ key: `h:${i.id}`, date: i.date, description: i.description, amount: i.amount, paidBy: i.paidBy, split: i.split, categoryId: i.categoryId, itemId: i.id, importId: i.importId, note: i.note })
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.description.localeCompare(b.description, 'sv')))
}

/** Hur mycket var och en bär av en rad (kostnad positiv). */
export function entryShare(h: Household, e: Pick<Entry, 'amount' | 'split' | 'date'>): { me: number; partner: number } {
  const cost = -e.amount
  const s = splitShares(h, e.split, e.date)
  return { me: cost * s.me, partner: cost * s.partner }
}

export interface Settlement {
  /** Summa kostnader (minus återbetalningar). */
  total: number
  paid: { me: number; partner: number }
  carry: { me: number; partner: number }
  /** Positivt: sambon betalar dig. Negativt: du betalar sambon. */
  net: number
  count: number
}

export function settle(h: Household, list: Entry[]): Settlement {
  const r: Settlement = { total: 0, paid: { me: 0, partner: 0 }, carry: { me: 0, partner: 0 }, net: 0, count: list.length }
  for (const e of list) {
    const cost = -e.amount
    const s = entryShare(h, e)
    r.total += cost
    r.paid[e.paidBy] += cost
    r.carry.me += s.me
    r.carry.partner += s.partner
  }
  // Det sambon ska bära minus det sambon redan betalat.
  r.net = r.carry.partner - r.paid.partner
  return r
}

/** Inkomstkvoter som gäller under en månad (fler än en om någon inkomst ändrats mitt i). */
export function monthRatios(h: Household, month: string): { from: string; me: number; partner: number }[] {
  const first = `${month}-01`
  const changes = [...new Set(h.incomes.filter((i) => monthKey(i.from) === month && i.from > first).map((i) => i.from))].sort()
  return [first, ...changes].map((from) => ({ from, ...incomeShares(h, from) }))
}

export function splitLabel(h: Household, split: Split, date?: string, short = false): string {
  if (split === 'lika') return '50/50'
  if (split === 'me') return `Bara ${h.myName}`
  if (split === 'partner') return `Bara ${h.partnerName}`
  if (!date) return 'Efter inkomst'
  const s = incomeShares(h, date)
  const pct = `${Math.round(s.me * 100)}/${Math.round(s.partner * 100)}`
  return short ? `Inkomst ${pct}` : `Efter inkomst (${pct})`
}

export const whoName = (h: Household, w: Who) => (w === 'me' ? h.myName : h.partnerName)
/** Genitiv: ”Kims”, men ”Alex” och ”Lars” (namn på s, x eller z får inget extra s). */
export const genitive = (name: string) => (/[sxz]$/i.test(name) ? name : `${name}s`)

/** ”Kim betalar 1 200 kr till Alex” för ett nettobelopp (positivt = sambon betalar dig). */
export function flowText(h: Household, net: number, kr: (n: number) => string): string {
  if (Math.abs(net) < 0.5) return 'Ni är kvitt'
  return net > 0 ? `${h.partnerName} betalar ${kr(net)} till ${h.myName}` : `${h.myName} betalar ${kr(-net)} till ${h.partnerName}`
}

/* ---------- Ändringar (körs inuti store.update) ---------- */

/** Lägg till eller ta bort dina transaktioner i det gemensamma. Påverkar aldrig själva transaktionerna. */
export function shareTx(d: AppData, ids: string[], on: boolean, ci: CatIndex, split?: Split) {
  const h = d.household
  if (!h) return
  for (const id of ids) {
    const next: { on?: boolean; split?: Split } = { ...h.links[id], on, ...(split ? { split } : {}) }
    // Delas den ändå via sin kategori räcker det att ta bort undantaget.
    const t = on ? d.transactions.find((x) => x.id === id) : undefined
    if (t) {
      delete next.on
      h.links[id] = next
      if (txShare(h, t, ci)) continue
      next.on = true
    }
    h.links[id] = next
  }
}

export function setEntrySplit(d: AppData, key: string, split: Split) {
  const h = d.household
  if (!h) return
  const [k, id] = splitKey(key)
  // En automatiskt delad transaktion behåller sin automatik; bara fördelningen sparas.
  if (k === 't') h.links[id] = { ...h.links[id], split }
  else {
    const i = h.items.find((x) => x.id === id)
    if (i) i.split = split
  }
}

/** Tar bort raden ur det gemensamma. Dina egna transaktioner finns kvar i den privata ekonomin. */
export function removeEntries(d: AppData, keys: string[]) {
  const h = d.household
  if (!h) return
  const items = new Set<string>()
  for (const key of keys) {
    const [k, id] = splitKey(key)
    if (k === 't') h.links[id] = { ...h.links[id], on: false }
    else items.add(id)
  }
  if (items.size) {
    h.items = h.items.filter((i) => !items.has(i.id))
    h.imports.forEach((im) => (im.itemIds = im.itemIds.filter((x) => !items.has(x))))
    h.imports = h.imports.filter((im) => im.itemIds.length > 0)
  }
}

function splitKey(key: string): ['t' | 'h', string] {
  return [key.slice(0, 1) as 't' | 'h', key.slice(2)]
}

/** Rader i formatet som importens dubblettkontroll förstår (ett gemensamt ”konto”). */
export const SHARED_ACCOUNT = '__gemensamt'
export function entriesAsTx(list: Entry[]): Transaction[] {
  return list.map((e) => ({ id: e.key, date: e.date, description: e.description, raw: e.description, accountId: SHARED_ACCOUNT, amount: e.amount, categoryId: e.categoryId, source: null }))
}

/** Vems belopp som visas i gemensam analys: allt, eller det var och en ska bära efter fördelningen. */
export type ShareView = 'all' | Who

/** Gemensamma rader som transaktioner för diagrammen (id = radens nyckel). Belopp enligt vy. */
export function analysisTx(h: Household, list: Entry[], view: ShareView): Transaction[] {
  const out: Transaction[] = []
  for (const e of list) {
    const amount = view === 'all' ? e.amount : -entryShare(h, e)[view]
    if (Math.abs(amount) < 0.005) continue
    out.push({ id: e.key, date: e.date, description: e.description, raw: e.description, accountId: SHARED_ACCOUNT, amount, categoryId: e.categoryId, source: null })
  }
  return out
}
