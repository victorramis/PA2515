/**
 * Avläsning av minPension. Sidan saknar öppet API, så vi läser det användaren själv ser när hen är inloggad:
 *  1. JSON-svar som minPensions webbapp hämtar (fångas i main-processen via Chrome DevTools-protokollet).
 *  2. Den synliga sidan: textblock runt varje belopp (extractPage körs i minPension-fönstret).
 * Tolkningen är medvetet oberoende av exakta CSS-klasser, eftersom de kan ändras utan förvarning.
 */

export type ScrapedKind = 'Allmän' | 'Tjänste' | 'Privat'

export interface ScrapedPension {
  name: string
  company: string
  value: number
  valueDate: string | null
  kind: ScrapedKind
  via: 'json' | 'sida'
}

export interface PageSnapshot {
  url: string
  title: string
  blocks: string[][]
  /** Större omgivande block för varje block (null om samma). */
  wide?: (string[] | null)[]
  /** Närmaste rubrik ovanför varje block, t.ex. ”Din intjänade pension”. */
  headings?: string[]
  text: string
}

export interface CapturedJson {
  url: string
  body: unknown
}

export interface ReadResult {
  pensions: ScrapedPension[]
  total: number | null // ”Totalt pensionskapital” om sidan visar det
  url: string
  title: string
  loggedIn: boolean
  jsonCount: number
  /** Sant när minPensions översikt (”Din intjänade pension”) kändes igen. */
  overview?: boolean
}

/* ------------------------------------------------------------------ */
/* Körs inne i minPension-fönstret. Får inte referera något utanför sig själv. */
export function extractPage(): PageSnapshot {
  const SEP = '[ \\u00a0\\u202f\\u2009.]'
  const AMT = new RegExp(`\\d{1,3}(?:${SEP}\\d{3})+(?:,\\d+)?\\s*(?:kronor|kr|SEK)(?![a-zåäö])|\\d{4,}(?:,\\d+)?\\s*(?:kronor|kr|SEK)(?![a-zåäö])|\\b\\d{1,3}\\s*(?:kronor|kr|SEK)(?![a-zåäö])`, 'g')
  const count = (t: string) => (t.match(AMT) || []).length
  const lines = (t: string) =>
    t
      .split(/\n|\t/)
      .map((x) => x.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
  const headingOf = (el: HTMLElement): string => {
    // Rubrik i blocket självt först (”Din intjänade pension” + summan), sedan närmaste rubrik ovanför.
    const own = el.querySelector('h1,h2,h3,h4,h5')
    if (own) return (own as HTMLElement).innerText.trim()
    let a: HTMLElement | null = el
    while (a) {
      let sib: Element | null = a.previousElementSibling
      while (sib) {
        const h = sib.matches('h1,h2,h3,h4,h5') ? sib : sib.querySelector('h1,h2,h3,h4,h5')
        if (h) return (h as HTMLElement).innerText.trim()
        sib = sib.previousElementSibling
      }
      a = a.parentElement
    }
    return ''
  }
  const seen = new Set<string>()
  const blocks: string[][] = []
  const wide: (string[] | null)[] = []
  const headings: string[] = []
  const all = Array.from(document.querySelectorAll<HTMLElement>('body *'))
  for (const el of all) {
    if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') continue
    // Text för skärmläsare och diagrambeskrivningar (”Figur som visar …”) är inte egna värden.
    const rect = el.getBoundingClientRect()
    if (rect.width < 4 || rect.height < 4) continue
    if (el.closest('figure,figcaption,svg,[role="img"],[aria-hidden="true"],.sr-only,.visually-hidden')) continue
    if (/^\s*(figur|diagram|grafik|bild) (som|över|med)/i.test(el.innerText || '')) continue
    const t = el.innerText || ''
    if (t.length > 160 || count(t) !== 1) continue
    // Bara det innersta elementet som innehåller beloppet.
    if (Array.from(el.children).some((c) => count((c as HTMLElement).innerText || '') === 1)) continue
    // Smalt block: väx så länge föräldern bara innehåller detta belopp (t.ex. en rad i en förklaring).
    let box: HTMLElement = el
    for (let i = 0; i < 8 && box.parentElement; i++) {
      const p = box.parentElement
      const pt = p.innerText || ''
      if (pt.length > 400 || count(pt) !== 1) break
      box = p
    }
    // Brett block: ett kort med upp till tre belopp (kapital, prognos, förändring). Används om det smala saknar namn.
    let big: HTMLElement = box
    for (let i = 0; i < 6 && big.parentElement; i++) {
      const p = big.parentElement
      const pt = p.innerText || ''
      if (pt.length > 700 || count(pt) > 3) break
      big = p
    }
    const key = box.innerText
    if (seen.has(key)) continue
    seen.add(key)
    blocks.push(lines(key))
    wide.push(big !== box ? lines(big.innerText) : null)
    headings.push(headingOf(box))
  }
  // Tabellrader som egna block.
  document.querySelectorAll('tr').forEach((tr) => {
    const t = (tr as HTMLElement).innerText || ''
    if (count(t) >= 1 && count(t) <= 3 && !seen.has(t)) {
      seen.add(t)
      blocks.push(lines(t.replace(/\t/g, '\n')))
      wide.push(null)
      headings.push(headingOf(tr as HTMLElement))
    }
  })
  return { url: location.href, title: document.title, blocks, wide, headings, text: (document.body.innerText || '').slice(0, 300000) }
}
/* ------------------------------------------------------------------ */

const MONTHS: Record<string, string> = {
  januari: '01', februari: '02', mars: '03', april: '04', maj: '05', juni: '06',
  juli: '07', augusti: '08', september: '09', oktober: '10', november: '11', december: '12'
}

export const COMPANIES = [
  'Pensionsmyndigheten', 'Alecta', 'AMF', 'Collectum', 'SEB', 'Skandia', 'Folksam', 'KPA', 'SPP', 'Storebrand',
  'Länsförsäkringar', 'Avanza', 'Nordnet', 'Swedbank', 'Handelsbanken', 'Nordea', 'Danske Bank', 'Movestic',
  'Futur', 'Danica', 'Euroaccident', 'Fora', 'Statens tjänstepensionsverk', 'SPV', 'Valcentralen', 'Max Matthiessen',
  'Söderberg', 'PFA', 'Lärarförsäkringar', 'Brummer', 'Garantum', 'Nordea Liv', 'If', 'Trygg-Hansa', 'Svenska kyrkans pensionskassa',
  'PRI', 'Bliwa', 'Unionen', 'Gouda', 'Lysa', 'Mangold', 'ICA Banken', 'Ikano', 'Sparbanken'
]

const NAME_RE =
  /(allmän pension|inkomstpension|premiepension|garantipension|tilläggspension|ATP|tjänstepension|ITPK|ITP ?1|ITP ?2|ITP|SAF-?LO|AKAP-?KR|AKAP-?KL|KAP-?KL|PA ?16|PA-?03|PISA|PFA ?\d*|avtalspension|privat pensionssparande|pensionssparande|IPS|pensionsförsäkring|fondförsäkring|traditionell (?:pensions)?försäkring|kapitalförsäkring|efterlevandeskydd|PPM)/i
const VALUE_LABEL = /(värde|behållning|kapital|saldo|marknadsvärde|fondvärde|försäkringskapital|återköpsvärde|summa sparat)/i
const MONTHLY = /(före skatt|efter skatt|betalas in|\/\s*mån|per månad|i månaden|kr\s*\/\s*mån|månadsbelopp|utbetalning|prognos|per år|\/\s*år|livsvarig|från \d{2} år)/i
/** Avsnitt vars belopp inte är sparat kapital (”Ditt pensionssparande … kr/mån betalas in”). */
const SKIP_SECTION = /(ditt pensionssparande|betalas in|inbetalning|prognos|simulera|utbetalning)/i
/** Rubriker vars stora siffra är en summa av allt: ”Din intjänade pension”, ”Totalt pensionskapital”. */
const TOTAL_HEADING = /(intjänade? pension|^intjänat|^totalt?\b|totalt pensionskapital|ditt pensionskapital|din samlade|^summa)/i
const TOTAL = /(totalt|summa|sammanlagt|total)/i
const AMT_RE = /(\d{1,3}(?:[    .]\d{3})+|\d{4,}|\d{1,3})(?:,(\d{1,2}))?\s*(?:kronor|kr|SEK)(?![a-zåäö])/g

export function parseKr(s: string): number[] {
  const out: number[] = []
  for (const m of s.matchAll(AMT_RE)) {
    const v = Number(m[1].replace(/[    .]/g, '') + (m[2] ? '.' + m[2] : ''))
    if (Number.isFinite(v)) out.push(v)
  }
  return out
}

export function parseSwedishDate(s: string): string | null {
  let m = s.match(/(20\d{2}|19\d{2})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = s.match(/(\d{1,2}) (januari|februari|mars|april|maj|juni|juli|augusti|september|oktober|november|december) (\d{4})/i)
  if (m) return `${m[3]}-${MONTHS[m[2].toLowerCase()]}-${m[1].padStart(2, '0')}`
  m = s.match(/(\d{1,2})[./](\d{1,2})[./](\d{4})/)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  return null
}

export function findCompany(s: string): string | null {
  // Längsta träff först (”Nordea Liv” före ”Nordea”).
  const hits = COMPANIES.filter((c) => new RegExp(`(^|[^A-Za-zÅÄÖåäö])${c.replace(/[-]/g, '\\-')}($|[^A-Za-zÅÄÖåäö])`, 'i').test(s)).sort((a, b) => b.length - a.length)
  return hits[0] ?? null
}

export function classify(name: string, company: string): ScrapedKind {
  const s = `${name} ${company}`
  if (/inkomstpension|premiepension|garantipension|tilläggspension|\bATP\b|PPM|allmän pension|pensionsmyndigheten/i.test(s)) return 'Allmän'
  if (/privat|IPS|individuellt pensionssparande|kapitalförsäkring/i.test(s)) return 'Privat'
  return 'Tjänste'
}

const isLabel = (l: string) => /^(värde|behållning|kapital|värdedatum|datum|bolag|förvaltare|försäkringsbolag|typ|status|visa|mer|läs mer|detaljer|se detaljer|fonder|avgift)\b/i.test(l)

/** Tolkar ett textblock (ett ”kort” eller en tabellrad) till en pension. */
export function parseBlock(lines: string[]): Omit<ScrapedPension, 'via'> | null {
  const joined = lines.join('\n')
  if (TOTAL.test(lines[0] ?? '') && !NAME_RE.test(lines[0])) return null
  let value: number | null = null
  let labelled = false
  lines.forEach((l, i) => {
    const amts = parseKr(l)
    if (!amts.length) return
    const ctx = `${lines[i - 1] ?? ''} ${l}`
    // ”+ 9 640 kr”, ”−300 kr”: inbetalning eller förändring, inte kapital.
    if (/^[+\u2212-]\s*\d/.test(l)) return
    if (MONTHLY.test(l) || (MONTHLY.test(lines[i - 1] ?? '') && !VALUE_LABEL.test(lines[i - 1] ?? ''))) return
    if (TOTAL.test(l) && !NAME_RE.test(l)) return
    const isLab = VALUE_LABEL.test(ctx)
    if (value === null || (isLab && !labelled)) {
      value = amts[0]
      labelled = isLab
    }
  })
  if (value === null || value < 100) return null
  const short = findCompany(joined) ?? ''
  // Hela bolagsraden om den står för sig själv (”SEB Pension och Försäkring”).
  const company = (short && lines.find((l) => l.includes(short) && !parseKr(l).length && l.length <= 50 && !NAME_RE.test(l))) || short
  const nameLine = lines.find((l) => NAME_RE.test(l) && parseKr(l).length === 0) ?? lines.find((l) => NAME_RE.test(l))
  const fallback = lines.find((l) => /[A-Za-zÅÄÖåäö]{3,}/.test(l) && !parseKr(l).length && !parseSwedishDate(l) && !isLabel(l) && l !== company && l.length < 80)
  let name = (nameLine ?? fallback ?? '').replace(AMT_RE, '').replace(company, '').replace(/\s+/g, ' ').trim()
  if (!name && company) name = company
  if (!name || (!company && !NAME_RE.test(joined))) return null
  if (name.length > 70) name = name.slice(0, 70)
  return { name, company, value, valueDate: parseSwedishDate(joined), kind: classify(name, company) }
}

/** ”Totalt pensionskapital 2 184 300 kr” om sidan visar en summa. */
export function findTotal(text: string): number | null {
  const lines = text.split('\n').map((s) => s.trim()).filter(Boolean)
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (/^totalt?\b|total[t]?.*(pension|kapital|värde|sparat)|(pension|kapital).*total|intjänade? pension|^intjänat\b/i.test(l)) {
      const next = lines[i + 1] ?? ''
      if (MONTHLY.test(l) || (!parseKr(l).length && MONTHLY.test(next))) continue
      const a = parseKr(l)[0] ?? parseKr(next)[0]
      if (a && a > 1000) return a
    }
  }
  return null
}

/* JSON ---------------------------------------------------------------- */
const VKEY = /^(value|varde|värde|behallning|behållning|kapital|capital|balance|amount|marketvalue|marknadsvarde|marknadsvärde|totalvalue|insurancevalue|fondvarde|fundvalue|currentvalue|savedamount|sparatbelopp|vardesumma)$/i
const NKEY = /^(name|namn|title|titel|productname|produktnamn|produkt|benamning|benämning|pensionname|pensionsnamn|displayname|description|beskrivning|typ|type|avtal|agreementname)$/i
const CKEY = /^(company|companyname|bolag|bolagsnamn|insurer|insurancecompany|forsakringsgivare|försäkringsgivare|provider|providername|institute|institut|organisation|organization|forvaltare|förvaltare|issuer|aktor|aktör)$/i
const DKEY = /(valuedate|vardedatum|värdedatum|date|datum|asof|updated)/i

function num(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string') {
    const k = parseKr(v.includes('kr') ? v : `${v} kr`)[0]
    if (k !== undefined) return k
  }
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    for (const k of ['amount', 'value', 'belopp', 'varde']) if (typeof o[k] === 'number') return o[k] as number
  }
  return null
}
function str(v: unknown): string | null {
  if (typeof v === 'string' && v.trim() && v.length < 120) return v.trim()
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    for (const k of ['name', 'namn', 'title', 'displayName']) if (typeof o[k] === 'string') return (o[k] as string).trim()
  }
  return null
}

export function parseJson(bodies: CapturedJson[]): Omit<ScrapedPension, 'via'>[] {
  const out: Omit<ScrapedPension, 'via'>[] = []
  const walk = (o: unknown, parentCompany: string | null, depth: number) => {
    if (depth > 12 || !o || typeof o !== 'object') return
    if (Array.isArray(o)) return o.forEach((x) => walk(x, parentCompany, depth + 1))
    const r = o as Record<string, unknown>
    const keys = Object.keys(r)
    let company = parentCompany
    for (const k of keys) if (CKEY.test(k) && str(r[k])) company = str(r[k])
    let value: number | null = null
    let name: string | null = null
    let date: string | null = null
    for (const k of keys) {
      if (value === null && VKEY.test(k)) value = num(r[k])
      if (name === null && NKEY.test(k)) name = str(r[k])
      if (date === null && DKEY.test(k) && typeof r[k] === 'string') date = parseSwedishDate(r[k] as string)
    }
    const looksPension = name && (NAME_RE.test(name) || company)
    if (value !== null && value >= 100 && looksPension && !TOTAL.test(name!)) {
      const comp = company ?? findCompany(name!) ?? ''
      out.push({ name: name!, company: comp, value, valueDate: date, kind: classify(name!, comp) })
    }
    for (const k of keys) walk(r[k], company, depth + 1)
  }
  bodies.forEach((b) => walk(b.body, null, 0))
  return out
}

/* Sammanställning ------------------------------------------------------- */
const norm = (s: string) => s.toLowerCase().replace(/[^a-zåäö0-9]/g, '')

export function dedupe(list: ScrapedPension[]): ScrapedPension[] {
  const out: ScrapedPension[] = []
  for (const p of list) {
    const same = out.find((o) => norm(o.name) === norm(p.name) && (norm(o.company) === norm(p.company) || !o.company || !p.company) && Math.abs(o.value - p.value) <= Math.max(1, o.value * 0.001))
    if (same) {
      if (!same.company && p.company) same.company = p.company
      if (!same.valueDate && p.valueDate) same.valueDate = p.valueDate
      continue
    }
    out.push({ ...p })
  }
  return out
}

const CATEGORY_LABEL = /^(allmän pension|tjänstepension|privat pension)$/i

/**
 * minPensions översikt, läst som text i den ordning sidan visar den:
 *   Din intjänade pension · 6 793 479 kr · 0 kr · Privat pension · 4 983 540 kr · Tjänstepension · 1 809 939 kr · Allmän pension
 * Bara belopp som står ensamma på sin rad intill en exakt typrubrik räknas. Diagrambeskrivningar,
 * inbetalningar (”+ 9 640 kr”) och prognoser hoppar vi över.
 */
export function parseOverviewText(text: string): { total: number | null; rows: { kind: ScrapedKind; name: string; value: number }[] } | null {
  const lines = text.split(/\n|\t/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean)
  const start = lines.findIndex((l) => /^din intjänade pension$|^intjänad pension$|^din intjänade pension\b/i.test(l))
  if (start < 0) return null
  const end = lines.findIndex((l, i) => i > start && /prognos|utforska|ditt pensionssparande|simulera/i.test(l) && !parseKr(l).length)
  const sec = lines.slice(start + 1, end > start ? end : start + 40)
  const amountOnly = (l: string) => parseKr(l).length === 1 && !/^[+\u2212-]/.test(l) && !/[A-Za-zÅÄÖåäö]{3,}/.test(l.replace(AMT_RE, ''))
  let total: number | null = null
  const rows: { kind: ScrapedKind; name: string; value: number }[] = []
  const used = new Set<number>()
  // Första beloppet är summan om det är störst och fler belopp följer (då paras det inte med en typ).
  const amts = sec.map((l, i) => (amountOnly(l) ? i : -1)).filter((i) => i >= 0)
  const first = amts[0]
  if (first !== undefined && amts.length >= 3) {
    const v = parseKr(sec[first])[0]
    if (amts.slice(1).every((i) => parseKr(sec[i])[0] <= v)) {
      total = v
      used.add(first)
    }
  }
  sec.forEach((l, i) => {
    if (!amountOnly(l) || used.has(i)) return
    const after = sec[i + 1] ?? ''
    const before = sec[i - 1] ?? ''
    const label = CATEGORY_LABEL.test(after) && !used.has(i + 1) ? i + 1 : CATEGORY_LABEL.test(before) && !used.has(i - 1) && !amountOnly(sec[i - 2] ?? '') ? i - 1 : -1
    if (label < 0) {
      if (total === null && !rows.length) total = parseKr(l)[0]
      return
    }
    used.add(label)
    const name = sec[label].replace(/^./, (c) => c.toUpperCase())
    if (!rows.some((r) => r.name.toLowerCase() === name.toLowerCase())) rows.push({ name, value: parseKr(l)[0], kind: classify(name, '') })
  })
  return rows.length ? { total, rows } : null
}

export function buildResult(page: PageSnapshot | null, json: CapturedJson[]): ReadResult {
  // minPensions översikt: summor per typ. Används i första hand, utan fondinnehav och diagramtext.
  const ov = page ? parseOverviewText(page.text) : null
  if (ov && ov.rows.some((r) => r.value > 0)) {
    const pensions: ScrapedPension[] = ov.rows
      .filter((r) => r.value > 0)
      .map((r) => ({ name: r.name, company: r.kind === 'Allmän' ? 'Pensionsmyndigheten' : 'Flera bolag', value: r.value, valueDate: null, kind: r.kind, via: 'sida' as const }))
    return { pensions, total: ov.total ?? findTotal(page!.text), url: page!.url, title: page!.title, loggedIn: true, jsonCount: json.length, overview: true }
  }
  const fromJson = parseJson(json).map((p) => ({ ...p, via: 'json' as const }))
  const fromPage: ScrapedPension[] = []
  page?.blocks.forEach((b, i) => {
    const heading = page.headings?.[i] ?? ''
    // Inbetalningar per månad och prognoser är inte sparat kapital.
    if (SKIP_SECTION.test(heading) && !/intjän|behållning|värde/i.test(heading)) return
    // Ett ensamt belopp utan namn under en summarubrik (”Din intjänade pension 6 793 479 kr”) är totalen,
    // inte en pension. Leta då inte efter ett namn i omgivningen (där kan diagrametiketter ligga).
    const bare = b.every((l) => !/[A-Za-zÅÄÖåäö]{3,}/.test(l.replace(AMT_RE, '')))
    if (bare && TOTAL_HEADING.test(heading)) return
    // Summarubrik i själva blocket före första beloppet: beloppet är totalen (runt den kan diagrametiketter stå).
    const firstAmt = b.findIndex((l) => parseKr(l).length > 0)
    if (b.slice(0, Math.max(0, firstAmt)).some((l) => TOTAL_HEADING.test(l) && !NAME_RE.test(l))) return
    const p = parseBlock(b) ?? (page.wide?.[i] && !bare ? parseBlock(page.wide[i]!) : null)
    if (p) fromPage.push({ ...p, via: 'sida' })
  })
  // JSON först: den är exaktare. Sidans block kompletterar.
  let pensions = dedupe([...fromJson, ...fromPage])
  // Summarader per typ (”Allmän pension” = inkomst + premie) tas bort när detaljraderna finns.
  // Finns bara summaraden, som på minPensions översikt, är den själva värdet.
  const isCategory = (p: ScrapedPension) => /^(allmän pension|tjänstepension|privat pension|privat pensionssparande)$/i.test(p.name.trim())
  pensions = pensions.filter((p) => {
    if (!isCategory(p)) return true
    const details = pensions.filter((o) => o !== p && o.kind === p.kind && !isCategory(o))
    const sum = details.reduce((a, o) => a + o.value, 0)
    return !(details.length >= 1 && Math.abs(sum - p.value) < 2)
  })
  // En rad som är lika stor som sidans totalsumma, eller som summan av alla andra rader, är en summering.
  const total = findTotal(page?.text ?? '')
  pensions = pensions.filter((p) => {
    const others = pensions.filter((o) => o !== p)
    if (!others.length) return true
    const sum = others.reduce((a, o) => a + o.value, 0)
    const isTotal = total !== null && Math.abs(p.value - total) < 2
    return !(isTotal || (others.length >= 2 && Math.abs(sum - p.value) < 2))
  })
  pensions.forEach((p) => {
    if (!p.company && isCategory(p)) p.company = p.kind === 'Allmän' ? 'Pensionsmyndigheten' : 'Flera bolag'
  })
  const text = page?.text ?? ''
  const loggedIn = !!page && !/logga in|bankid/i.test(page.title) && (/logga ut/i.test(text) || pensions.length > 0)
  return { pensions, total, url: page?.url ?? '', title: page?.title ?? '', loggedIn, jsonCount: json.length }
}
