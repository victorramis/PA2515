import type { ScrapedPension } from '../../../shared/minpension'
import type { AppData, PensionItem, PrivateAsset } from './types'

const norm = (s: string) => s.toLowerCase().replace(/[^a-zåäö0-9]/g, '')
const KIND_COLOR = { Allmän: '#2E7D8C', Tjänste: '#D9822B', Privat: '#8A5CC2' } as const
const COLORS = ['#2E7D8C', '#3E95CF', '#D9822B', '#8A5CC2', '#3F9B5F', '#B5932A', '#C4537A', '#5B6BD6', '#A8674A', '#7A8691']

/** Hittar befintlig pension som en avläst rad motsvarar. */
export function matchItem(items: PensionItem[], s: Pick<ScrapedPension, 'name' | 'company' | 'kind'>, taken: Set<string> = new Set()): PensionItem | null {
  const free = items.filter((i) => !taken.has(i.id))
  const n = norm(s.name)
  const c = norm(s.company)
  const sameCompany = (i: PensionItem) => !c || norm(i.company).includes(c) || c.includes(norm(i.company))
  // Summarader från minPensions översikt (”Tjänstepension”, ”Allmän pension”) matchar bara exakt samma namn.
  if (/^(allmän pension|tjänstepension|privat pension)$/i.test(s.name.trim())) return free.find((i) => norm(i.name) === n) ?? null
  return (
    free.find((i) => norm(i.name) === n && sameCompany(i)) ??
    free.find((i) => (norm(i.name).includes(n) || n.includes(norm(i.name))) && n.length >= 3 && sameCompany(i)) ??
    (() => {
      const cands = free.filter((i) => i.kind === s.kind && c && sameCompany(i))
      return cands.length === 1 ? cands[0] : null
    })()
  )
}

export function newItem(s: Pick<ScrapedPension, 'name' | 'company' | 'kind'>, existing: PensionItem[]): PensionItem {
  const base = norm(`${s.name}-${s.company}`).slice(0, 24) || 'pension'
  let id = `p-${base}`
  for (let k = 2; existing.some((e) => e.id === id); k++) id = `p-${base}-${k}`
  const used = new Set(existing.map((e) => e.color))
  return {
    id,
    name: s.name,
    sub: s.kind === 'Allmän' ? 'Allmän pension' : s.kind === 'Tjänste' ? 'Tjänstepension' : 'Privat pension',
    company: s.company || 'Okänt bolag',
    kind: s.kind,
    // Typens färg i första hand: allmän petrol, tjänste orange, privat violett.
    color: [KIND_COLOR[s.kind], ...COLORS].find((c) => !used.has(c)) ?? KIND_COLOR[s.kind]
  }
}

/** Pensionskapital i de fyra hinkar som pensionsmodellen räknar med: inkomst, premie, tjänste, privat. */
export function pensionBuckets(d: AppData): number[] {
  const last = d.snapshots[d.snapshots.length - 1]
  const out = [0, 0, 0, 0]
  if (!last) return out
  for (const [id, v] of Object.entries(last.values)) {
    const it = d.pensions.find((p) => p.id === id)
    if (!it) continue
    const name = it.name.toLowerCase()
    const j = it.kind === 'Allmän' ? (/premie|ppm/.test(name) ? 1 : 0) : it.kind === 'Tjänste' ? 2 : 3
    out[j] += v.value
  }
  return out
}

/** Eget företag (holdingbolag) påslaget? Uttryckligt val i inställningarna, annars på om det finns bolagsdata. */
export function hasHolding(d: AppData): boolean {
  return d.settings.holding ?? d.privateAssets.some((a) => a.id.startsWith('hold'))
}

export const isHoldingAsset = (id: string) => id.startsWith('hold')

/** Scenariot utan bolag: inget kapital, ingen försäljning, inga uttag. Sparade bolagsvärden ligger kvar orörda. */
export function withoutHolding<T extends { hc: number; sh0: number; salePrice: number; hSal: number; hDiv: number; gb: number; inv?: number; hPeople?: { id: string; name: string; sal: number }[] }>(A: T): T {
  return { ...A, hc: 0, sh0: 0, salePrice: 0, hSal: 0, hDiv: 0, gb: 0, inv: 0, hPeople: [] }
}

/** Slår på eller av holdingbolaget. Påslag utan bolagsdata skapar tomma kort att fylla i. */
export function setHolding(d: AppData, on: boolean) {
  d.settings.holding = on
  if (on && !d.privateAssets.some((a) => isHoldingAsset(a.id))) {
    d.privateAssets.push(
      { id: 'hold-cash', name: 'Eget företag, likvida medel', value: 0, sub: 'Bolagskonto · ange värde', color: '#8A5CC2' },
      { id: 'hold-shares', name: 'Onoterade aktier i bolaget', value: 0, sub: 'Uppskattat värde · ange värde', color: '#B5932A' }
    )
  }
  // Värden som redan finns i pensionsplanen flyttas till de nya korten (och tvärtom).
  if (on) syncLinked(d, new Date().toISOString().slice(0, 10))
}

/**
 * Värden som både visas som tillgång under Pension och används i pensionsplanen: ISK, bolagets
 * likvida medel och de onoterade aktierna. Det finns ett värde per tillgång, och alla scenarier får det.
 */
export type LinkedKey = 'isk' | 'hc' | 'sh0'
export const LINKED: Record<LinkedKey, { id: string; name: string; color: string; place: string; scenarioDefault: number }> = {
  // scenarioDefault: exemplets värde i nya scenarier, för att känna igen ett värde som aldrig angetts.
  isk: { id: 'isk', name: 'ISK', color: '#3E95CF', place: 'Investeringssparkonto', scenarioDefault: 684300 },
  hc: { id: 'hold-cash', name: 'Eget företag, likvida medel', color: '#8A5CC2', place: 'Bolagskonto', scenarioDefault: 310000 },
  sh0: { id: 'hold-shares', name: 'Onoterade aktier i bolaget', color: '#B5932A', place: 'Uppskattat värde', scenarioDefault: 4200000 }
}
export const linkedKeyOf = (assetId: string): LinkedKey | undefined => (Object.keys(LINKED) as LinkedKey[]).find((k) => LINKED[k].id === assetId)

export const ISK_ID = LINKED.isk.id
export const ISK_COLOR = LINKED.isk.color

/** Har användaren angett ett värde? Tomma kort från påslaget eget företag ("ange värde") räknas inte. */
const isSet = (a: PrivateAsset | undefined) => !!a && !(a.value === 0 && /ange värde/.test(a.sub))

export const linkedValue = (d: AppData, k: LinkedKey): number => d.privateAssets.find((a) => a.id === LINKED[k].id)?.value ?? 0
export const iskValue = (d: AppData): number => linkedValue(d, 'isk')

/** Sätter värdet: uppdaterar (eller skapar) tillgången med historik, och alla scenarier. */
export function setLinked(d: AppData, k: LinkedKey, value: number, today: string, where?: string) {
  const L = LINKED[k]
  const v = Math.max(0, Math.round(value))
  let a = d.privateAssets.find((x) => x.id === L.id)
  const wasSet = isSet(a)
  if (!a) {
    a = { id: L.id, name: L.name, value: v, sub: '', color: L.color, history: [] }
    if (k === 'isk') d.privateAssets.unshift(a)
    else d.privateAssets.push(a)
  } else if (wasSet && !a.history?.length && a.value !== v) {
    // Första ändringen: spara även det tidigare värdet, så att historiken börjar rätt.
    const y = new Date(`${today}T12:00:00`)
    y.setDate(y.getDate() - 1)
    a.history = [{ date: y.toISOString().slice(0, 10), value: a.value }]
  }
  a.history = [...(a.history ?? []).filter((p) => p.date !== today), { date: today, value: v }].sort((x, y) => (x.date < y.date ? -1 : 1))
  a.value = v
  const place = where !== undefined ? where.trim() : a.sub.split(' · ')[0]
  a.sub = `${place && !/^\d{4}-|ange värde|uppdaterat|manuellt/.test(place) ? place : L.place} · uppdaterat ${today}`
  for (const s of Object.values(d.scenarios)) s[k] = v
}
export const setIsk = (d: AppData, value: number, today: string, where?: string) => setLinked(d, 'isk', value, today, where)

/**
 * Håller tillgångarna och scenarierna i takt. Äldre data hade värdena bara i scenarierna: har ett
 * scenario ett eget värde (inte exemplets) och tillgången saknar värde, flyttas det till tillgången.
 * Annars får scenarierna tillgångens värde (0 om inget är angivet). Returnerar true om något ändrades.
 */
export function syncLinked(d: AppData, today: string): boolean {
  let changed = false
  const sc = Object.entries(d.scenarios)
  for (const k of Object.keys(LINKED) as LinkedKey[]) {
    const L = LINKED[k]
    const asset = d.privateAssets.find((x) => x.id === L.id)
    if (!isSet(asset)) {
      const own = sc.find(([n, s]) => n === 'a50' && s[k] !== L.scenarioDefault) ?? sc.find(([, s]) => s[k] !== L.scenarioDefault)
      // Bolagets värden flyttas bara när eget företag finns (annars räknas de inte alls).
      if (own && (k === 'isk' || hasHolding(d))) {
        setLinked(d, k, own[1][k], today)
        changed = true
        continue
      }
    }
    const v = asset?.value ?? 0
    for (const [, s] of sc) if (s[k] !== v) ((s[k] = v), (changed = true))
  }
  return changed
}
export const syncIsk = syncLinked
