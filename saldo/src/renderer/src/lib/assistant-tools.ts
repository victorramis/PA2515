import { balanceAccounts, importSources, catIndex, isExpense, isIncome, merchantName, monthFlows, accountBalance, totalBalance, UNCAT, type CatIndex } from './analytics'
import { monthKey, shiftMonth } from './format'
import { analysisTx, entries, entryShare, incomeAt, incomeShares, settle, type Household, type ShareView } from './household'
import { hasHolding, isHoldingAsset, pensionBuckets, withoutHolding } from './pension-map'
import { PENSION_NAMES, simulate, type SimInput } from './pension-sim'
import type { AppData, Transaction } from './types'

/**
 * Verktyg som Claude kan anropa i chatten. De körs här i gränssnittet mot din lokala data, och bara
 * resultatet (sammanställningar, inte hela datan) skickas till Claude. När de privata delarna är låsta
 * finns bara de gemensamma verktygen.
 */

export type JsonSchema = {
  type: 'object'
  properties: Record<string, { type: 'string' | 'number' | 'integer' | 'boolean'; description: string; enum?: string[] }>
  required: string[]
  additionalProperties: false
}

export interface ToolDef {
  name: string
  description: string
  input_schema: JsonSchema
  /** Får användas när de privata delarna är låsta (rör bara gemensam data eller ingen data alls). */
  shared: boolean
  /** Kräver gemensam ekonomi. */
  household?: boolean
  run: (ctx: ToolCtx, input: Record<string, unknown>) => unknown
}

export interface ToolCtx {
  d: AppData
  /** Ersätt era namn med ”Du” och ”Sambon” i det som skickas. */
  anonymize: boolean
  today: Date
}

const MONTH = { type: 'string' as const, description: 'Månad som ÅÅÅÅ-MM.' }
const obj = (properties: JsonSchema['properties'] = {}, required: string[] = []): JsonSchema => ({ type: 'object', properties, required, additionalProperties: false })

const r0 = (n: number) => Math.round(n)
const curMonth = (today: Date) => `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`
const isMonth = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s)

/** Månader från–till (inklusive). Standard: de senaste 12 månaderna till och med innevarande. */
export function monthRange(today: Date, from?: unknown, to?: unknown): string[] {
  const end = isMonth(to) ? to : curMonth(today)
  const start = isMonth(from) ? from : shiftMonth(end, -11)
  const out: string[] = []
  for (let m = start; m <= end && out.length < 120; m = shiftMonth(m, 1)) out.push(m)
  return out
}

function names(h: Household, anonymize: boolean) {
  return anonymize ? { me: 'Du', partner: 'Sambon' } : { me: h.myName, partner: h.partnerName }
}

/** Huvudkategori eller underkategori som matchar namnet (skiftlägesokänsligt). */
function findCat(ci: CatIndex, d: AppData, name: unknown) {
  if (typeof name !== 'string' || !name.trim()) return null
  const q = name.trim().toLowerCase()
  return d.categories.find((c) => c.name.toLowerCase() === q) ?? d.categories.find((c) => c.name.toLowerCase().includes(q)) ?? null
}

function catName(ci: CatIndex, id: string | null): string {
  if (!id || id === UNCAT) return 'Okategoriserad'
  const c = ci.byId.get(id)
  if (!c) return 'Okänd'
  const m = c.parentId ? ci.byId.get(c.parentId) : null
  return m ? `${m.name} › ${c.name}` : c.name
}

const ongoing = (today: Date, months: string[]) => (months.includes(curMonth(today)) ? `${curMonth(today)} pågår och är inte komplett.` : undefined)

/** Utgifter per huvud- eller underkategori för månaderna. */
function spendTable(txs: Transaction[], ci: CatIndex, months: string[], parentId: string | null) {
  const set = new Set(months)
  const per = new Map<string, { sum: number; byMonth: Map<string, number> }>()
  for (const t of txs) {
    const m = monthKey(t.date)
    if (!set.has(m) || !isExpense(t, ci)) continue
    let key: string
    if (parentId) {
      const main = ci.main(t.categoryId)
      if (main?.id !== parentId) continue
      key = t.categoryId ?? UNCAT
    } else key = ci.main(t.categoryId)?.id ?? UNCAT
    const e = per.get(key) ?? { sum: 0, byMonth: new Map() }
    e.sum += -t.amount
    e.byMonth.set(m, (e.byMonth.get(m) ?? 0) + -t.amount)
    per.set(key, e)
  }
  return [...per.entries()]
    .sort((a, b) => b[1].sum - a[1].sum)
    .map(([id, e]) => ({
      kategori: catName(ci, id),
      summa: r0(e.sum),
      snitt_per_manad: r0(e.sum / months.length),
      per_manad: Object.fromEntries(months.map((m) => [m, r0(e.byMonth.get(m) ?? 0)]))
    }))
}

/* ---------- Verktygen ---------- */

export const TOOLS: ToolDef[] = [
  {
    name: 'ekonomi_oversikt',
    description:
      'Översikt över användarens privata ekonomi: konton med saldo, totalt saldo, inkomster, utgifter och sparande per månad de senaste 12 månaderna, sparkvot och hur många transaktioner som saknar kategori. Börja gärna här för allmänna frågor.',
    input_schema: obj(),
    shared: false,
    run: ({ d, today }) => {
      const ci = catIndex(d.categories)
      const end = curMonth(today)
      const flows = monthFlows(d.transactions, ci, end, 12)
      const done = flows.filter((f) => f.key !== end && (f.inc || f.exp))
      const inc = done.reduce((a, f) => a + f.inc, 0)
      const exp = done.reduce((a, f) => a + f.exp, 0)
      return {
        idag: today.toISOString().slice(0, 10),
        konton: balanceAccounts(d).map((a) => ({ namn: a.name, bank: a.bank, typ: a.kind, saldo: r0(accountBalance(a, d.transactions)), uppdaterad: a.updatedAt.slice(0, 10) })),
        importkallor: importSources(d).map((a) => ({ namn: a.name, senast_importerad: a.updatedAt.slice(0, 10) })),
        totalt_saldo: r0(totalBalance(d)),
        per_manad: flows.map((f) => ({ manad: f.key, inkomster: r0(f.inc), utgifter: r0(f.exp), netto: r0(f.net) })),
        hela_manader: { antal: done.length, snitt_inkomster: r0(inc / Math.max(1, done.length)), snitt_utgifter: r0(exp / Math.max(1, done.length)), sparkvot_pct: inc > 0 ? Math.round(((inc - exp) / inc) * 1000) / 10 : null },
        okategoriserade: d.transactions.filter((t) => !t.categoryId && !t.skipped).length,
        not: `${end} pågår och är inte komplett. Överföringar mellan egna konton räknas inte. Importkällor (t.ex. kort som läses in med fil) har inget saldo och ingår inte i totalt_saldo; deras transaktioner räknas i inkomster och utgifter.`
      }
    }
  },
  {
    name: 'utgifter_per_kategori',
    description:
      'Användarens privata utgifter per huvudkategori för en period, med summa, snitt per månad och belopp per månad. Ange kategori för att i stället få underkategorierna i den huvudkategorin.',
    input_schema: obj({ fran: { ...MONTH, description: 'Första månad, ÅÅÅÅ-MM. Standard: 11 månader före till.' }, till: { ...MONTH, description: 'Sista månad, ÅÅÅÅ-MM. Standard: innevarande månad.' }, kategori: { type: 'string', description: 'Namn på en huvudkategori, t.ex. "Mat och dryck".' } }),
    shared: false,
    run: ({ d, today }, i) => {
      const ci = catIndex(d.categories)
      const months = monthRange(today, i.fran, i.till)
      const c = i.kategori ? findCat(ci, d, i.kategori) : null
      if (i.kategori && !c) return { fel: `Hittar ingen kategori som heter "${i.kategori}".`, kategorier: d.categories.filter((x) => !x.parentId).map((x) => x.name) }
      const main = c ? ci.main(c.id) : null
      return { manader: months, ...(main ? { huvudkategori: main.name } : {}), rader: spendTable(d.transactions, ci, months, main?.id ?? null), not: ongoing(today, months) }
    }
  },
  {
    name: 'sok_transaktioner',
    description: 'Söker bland användarens privata transaktioner. Alla villkor är valfria. Ger högst 100 rader, nyast först, och summan av alla träffar.',
    input_schema: obj({
      text: { type: 'string', description: 'Del av beskrivningen, t.ex. "ICA" eller "Netflix".' },
      kategori: { type: 'string', description: 'Namn på huvud- eller underkategori.' },
      fran: { type: 'string', description: 'Från datum ÅÅÅÅ-MM-DD.' },
      till: { type: 'string', description: 'Till datum ÅÅÅÅ-MM-DD.' },
      min_belopp: { type: 'number', description: 'Minsta belopp i kronor (absolutbelopp).' },
      typ: { type: 'string', enum: ['utgift', 'inkomst', 'alla'], description: 'Standard: alla.' },
      max_rader: { type: 'integer', description: 'Högst så här många rader, 1–100. Standard 40.' }
    }),
    shared: false,
    run: ({ d }, i) => {
      const ci = catIndex(d.categories)
      const c = i.kategori ? findCat(ci, d, i.kategori) : null
      if (i.kategori && !c) return { fel: `Hittar ingen kategori som heter "${i.kategori}".` }
      const ids = c ? new Set([c.id, ...d.categories.filter((x) => x.parentId === c.id).map((x) => x.id)]) : null
      const q = typeof i.text === 'string' ? i.text.toLowerCase() : ''
      const hits = d.transactions
        .filter((t) => {
          if (q && !t.description.toLowerCase().includes(q) && !t.raw.toLowerCase().includes(q)) return false
          if (ids && !ids.has(t.categoryId ?? '')) return false
          if (typeof i.fran === 'string' && t.date < i.fran) return false
          if (typeof i.till === 'string' && t.date > i.till) return false
          if (typeof i.min_belopp === 'number' && Math.abs(t.amount) < i.min_belopp) return false
          if (i.typ === 'utgift' && !isExpense(t, ci)) return false
          if (i.typ === 'inkomst' && !isIncome(t, ci)) return false
          return true
        })
        .sort((a, b) => (a.date < b.date ? 1 : -1))
      const n = Math.min(100, Math.max(1, typeof i.max_rader === 'number' ? Math.floor(i.max_rader) : 40))
      const acc = new Map(d.accounts.map((a) => [a.id, a.name]))
      return {
        antal_traffar: hits.length,
        summa: r0(hits.reduce((a, t) => a + t.amount, 0)),
        rader: hits.slice(0, n).map((t) => ({ datum: t.date, beskrivning: t.description, belopp: Math.round(t.amount * 100) / 100, kategori: catName(ci, t.categoryId), konto: acc.get(t.accountId) ?? '' })),
        ...(hits.length > n ? { not: `Visar ${n} av ${hits.length}.` } : {})
      }
    }
  },
  {
    name: 'storsta_handlare',
    description: 'De handlare/mottagare där användaren har spenderat mest under en period, med summa och antal köp.',
    input_schema: obj({ fran: { ...MONTH, description: 'Första månad ÅÅÅÅ-MM. Standard: 11 månader före till.' }, till: { ...MONTH, description: 'Sista månad ÅÅÅÅ-MM. Standard: innevarande.' }, antal: { type: 'integer', description: 'Antal handlare, 1–50. Standard 15.' } }),
    shared: false,
    run: ({ d, today }, i) => {
      const ci = catIndex(d.categories)
      const months = new Set(monthRange(today, i.fran, i.till))
      const map = new Map<string, { summa: number; antal: number; kategori: string }>()
      for (const t of d.transactions) {
        if (!months.has(monthKey(t.date)) || !isExpense(t, ci) || t.amount >= 0) continue
        const name = merchantName(t.description)
        const e = map.get(name) ?? { summa: 0, antal: 0, kategori: catName(ci, t.categoryId) }
        e.summa += -t.amount
        e.antal++
        map.set(name, e)
      }
      const n = Math.min(50, Math.max(1, typeof i.antal === 'number' ? Math.floor(i.antal) : 15))
      return { handlare: [...map.entries()].sort((a, b) => b[1].summa - a[1].summa).slice(0, n).map(([namn, e]) => ({ namn, summa: r0(e.summa), antal: e.antal, kategori: e.kategori })) }
    }
  },
  {
    name: 'aterkommande_kostnader',
    description: 'Hittar återkommande kostnader (abonnemang, avgifter, hyra, försäkringar m.m.): handlare med köp i minst 3 av de senaste 4 hela månaderna, med ungefärligt belopp per månad.',
    input_schema: obj(),
    shared: false,
    run: ({ d, today }) => {
      const ci = catIndex(d.categories)
      const end = shiftMonth(curMonth(today), -1)
      const months = [3, 2, 1, 0].map((k) => shiftMonth(end, -k))
      const set = new Set(months)
      const map = new Map<string, { byMonth: Map<string, number>; kategori: string }>()
      for (const t of d.transactions) {
        const m = monthKey(t.date)
        if (!set.has(m) || !isExpense(t, ci) || t.amount >= 0) continue
        const name = merchantName(t.description)
        const e = map.get(name) ?? { byMonth: new Map(), kategori: catName(ci, t.categoryId) }
        e.byMonth.set(m, (e.byMonth.get(m) ?? 0) + -t.amount)
        map.set(name, e)
      }
      const out = [...map.entries()]
        .filter(([, e]) => e.byMonth.size >= 3)
        .map(([namn, e]) => {
          const vals = [...e.byMonth.values()]
          const avg = vals.reduce((a, v) => a + v, 0) / vals.length
          const spread = Math.max(...vals) - Math.min(...vals)
          return { namn, per_manad: r0(avg), jamnt_belopp: spread <= Math.max(20, avg * 0.1), manader: e.byMonth.size, kategori: e.kategori }
        })
        .sort((a, b) => b.per_manad - a.per_manad)
      return { manader: months, kostnader: out, summa_per_manad: r0(out.reduce((a, x) => a + x.per_manad, 0)), not: 'jamnt_belopp=true tyder på ett fast abonnemang; false kan vara vanliga inköp (t.ex. matbutik).' }
    }
  },
  {
    name: 'pension_och_tillgangar',
    description:
      'Användarens pension och sparande: senaste värden från minPension per pension, kapital per typ, privata tillgångar, födelseår och de sparade pensionsscenarierna med prognos (pension och kassaflöde efter att användaren slutat jobba, om pengarna räcker till 90 år).',
    input_schema: obj(),
    shared: false,
    run: ({ d, today }) => {
      const last = d.snapshots[d.snapshots.length - 1]
      const holdingOn = hasHolding(d)
      const B = pensionBuckets(d)
      const age = today.getFullYear() - d.settings.birthYear
      const inp: SimInput = { birthYear: d.settings.birthYear, currentAge: age, capital: B, churchFee: d.settings.churchFee, stateTaxThreshold: d.settings.stateTaxThreshold }
      const scen = Object.values(d.scenarios).map((A0) => {
        const A = holdingOn ? A0 : withoutHolding(A0)
        const S = simulate(A, inp)
        const at = (a: number) => S.rows.find((x) => x.a === a)
        const after = at(A.R + 1)
        return {
          namn: A.name,
          slutar_jobba_vid: A.R,
          utgifter_per_manad: { medan_jobbar: A.expW, efter: A.expR },
          real_avkastning_pct: A.rA,
          pensionsinsattning_per_manad: A.p.map((p, j) => ({ typ: PENSION_NAMES[j], insattning: p.dep, uttag_fran: p.start, ar: p.yrs || 'livsvarigt' })),
          ...(after ? { forsta_aret_efter: { alder: after.a, pension_netto_per_manad: r0(after.nPen / 12), utgifter_per_manad: r0(after.exp / 12), uttag_ur_sparande_per_manad: r0(after.draw / 12) } } : {}),
          pengarna_tar_slut_vid: S.broke,
          tillgangar_vid_90: (() => {
            const x = at(90)
            return x ? r0(x.liq + x.isk + x.sp + x.hold) : null
          })()
        }
      })
      return {
        fodelsear: d.settings.birthYear,
        alder: age,
        kommun: d.settings.municipality,
        hamtad: last?.fetchedAt ?? null,
        pensioner: last ? d.pensions.filter((p) => last.values[p.id]).map((p) => ({ namn: p.name, bolag: p.company, typ: p.kind, varde: r0(last.values[p.id].value) })) : [],
        kapital_per_typ: Object.fromEntries(PENSION_NAMES.map((n, j) => [n, r0(B[j])])),
        privata_tillgangar: d.privateAssets.filter((a) => holdingOn || !isHoldingAsset(a.id)).map((a) => ({ namn: a.name, varde: r0(a.value), beskrivning: a.sub })),
        scenarier: scen,
        not: 'Prognoserna är i dagens penningvärde och en förenklad modell.'
      }
    }
  },
  {
    name: 'gemensam_oversikt',
    description:
      'Den gemensamma ekonomin med sambon: inkomster efter skatt och fördelning, vilka kategorier som delas automatiskt, och per månad totala gemensamma kostnader, vad var och en betalat och ska bära, och vem som ska betala vem (avräkning).',
    input_schema: obj({ fran: { ...MONTH, description: 'Första månad ÅÅÅÅ-MM. Standard: 11 månader före till.' }, till: { ...MONTH, description: 'Sista månad ÅÅÅÅ-MM. Standard: innevarande.' } }),
    shared: true,
    household: true,
    run: ({ d, today, anonymize }, i) => {
      const h = d.household!
      const ci = catIndex(d.categories)
      const nm = names(h, anonymize)
      const now = today.toISOString().slice(0, 10)
      const s = incomeShares(h, now)
      const all = entries(d, ci)
      const months = monthRange(today, i.fran, i.till)
      return {
        personer: nm,
        inkomst_efter_skatt_per_manad: { [nm.me]: incomeAt(h, 'me', now), [nm.partner]: incomeAt(h, 'partner', now) },
        fordelning_efter_inkomst_pct: { [nm.me]: Math.round(s.me * 100), [nm.partner]: Math.round(s.partner * 100) },
        inkomsthistorik: h.incomes.map((x) => ({ vem: nm[x.who], fran: x.from, belopp: x.amount })),
        delas_automatiskt: h.autoCats.map((id) => catName(ci, id)),
        per_manad: months.map((m) => {
          const list = all.filter((e) => monthKey(e.date) === m)
          const st = settle(h, list)
          const done = h.settled[m]
          return {
            manad: m,
            kostnader: r0(st.total),
            betalat: { [nm.me]: r0(st.paid.me), [nm.partner]: r0(st.paid.partner) },
            ska_bara: { [nm.me]: r0(st.carry.me), [nm.partner]: r0(st.carry.partner) },
            avrakning: Math.abs(st.net) < 0.5 ? 'kvitt' : st.net > 0 ? `${nm.partner} betalar ${r0(st.net)} kr till ${nm.me}` : `${nm.me} betalar ${r0(-st.net)} kr till ${nm.partner}`,
            avraknad: done ? { datum: done.date, belopp: done.amount, ...(done.via ? { via: done.via } : {}) } : false
          }
        }),
        not: ongoing(today, months)
      }
    }
  },
  {
    name: 'gemensamma_kostnader',
    description: 'De gemensamma kostnaderna per kategori för en period: totalt, eller bara den del som en av er bär efter fördelningen. Ange kategori för underkategorierna. Ger också de största enskilda posterna.',
    input_schema: obj({
      fran: { ...MONTH, description: 'Första månad ÅÅÅÅ-MM. Standard: 11 månader före till.' },
      till: { ...MONTH, description: 'Sista månad ÅÅÅÅ-MM. Standard: innevarande.' },
      vy: { type: 'string', enum: ['totalt', 'min_del', 'sambons_del'], description: 'Standard: totalt.' },
      kategori: { type: 'string', description: 'Namn på en huvudkategori.' }
    }),
    shared: true,
    household: true,
    run: ({ d, today, anonymize }, i) => {
      const h = d.household!
      const ci = catIndex(d.categories)
      const nm = names(h, anonymize)
      const months = monthRange(today, i.fran, i.till)
      const view: ShareView = i.vy === 'min_del' ? 'me' : i.vy === 'sambons_del' ? 'partner' : 'all'
      const list = entries(d, ci).filter((e) => months.includes(monthKey(e.date)))
      const c = i.kategori ? findCat(ci, d, i.kategori) : null
      if (i.kategori && !c) return { fel: `Hittar ingen kategori som heter "${i.kategori}".` }
      const main = c ? ci.main(c.id) : null
      const txs = analysisTx(h, list, view)
      const top = [...list]
        .filter((e) => !main || ci.main(e.categoryId)?.id === main.id)
        .sort((a, b) => a.amount - b.amount)
        .slice(0, 15)
        .map((e) => {
          const sh = entryShare(h, e)
          return { datum: e.date, beskrivning: e.description, belopp: r0(-e.amount), betalad_av: nm[e.paidBy], kategori: catName(ci, e.categoryId), [`${nm.me}_bar`]: r0(sh.me), [`${nm.partner}_bar`]: r0(sh.partner) }
        })
      return { vy: view === 'all' ? 'totalt' : `${nm[view]} del`, manader: months, ...(main ? { huvudkategori: main.name } : {}), rader: spendTable(txs, ci, months, main?.id ?? null), storsta_poster: top, not: ongoing(today, months) }
    }
  },
  {
    name: 'kategorier',
    description: 'Listar kategorierna (huvudkategorier med underkategorier) och deras typ. Innehåller inga belopp.',
    input_schema: obj(),
    shared: true,
    run: ({ d }) => ({
      kategorier: d.categories
        .filter((c) => !c.parentId)
        .map((m) => ({ namn: m.name, typ: m.type, ...(m.excluded ? { raknas_inte: true } : {}), under: d.categories.filter((c) => c.parentId === m.id).map((c) => c.name) }))
    })
  },
  {
    name: 'rakna_sparande',
    description:
      'Räknar ut hur ett sparande växer med ränta-på-ränta: startbelopp, månadssparande, årlig avkastning och antal år. Ger slutvärde, insatt belopp och avkastning, år för år. Kan även räkna ISK-skatt.',
    input_schema: obj(
      {
        startbelopp: { type: 'number', description: 'Belopp i dag, kr.' },
        manadsbelopp: { type: 'number', description: 'Insättning per månad, kr.' },
        avkastning_pct: { type: 'number', description: 'Förväntad årlig avkastning i procent, t.ex. 6.' },
        ar: { type: 'integer', description: 'Antal år, 1–60.' },
        isk_skatt_pct: { type: 'number', description: 'Schablonskatt på ISK per år i procent av kapitalet (valfritt), t.ex. 1.065.' }
      },
      ['manadsbelopp', 'avkastning_pct', 'ar']
    ),
    shared: true,
    run: (_c, i) => compound(Number(i.startbelopp ?? 0), Number(i.manadsbelopp), Number(i.avkastning_pct), Math.floor(Number(i.ar)), Number(i.isk_skatt_pct ?? 0))
  }
]

/** Ränta-på-ränta med månatliga insättningar. Skatten dras en gång per år på kapitalet vid årets slut. */
export function compound(start: number, monthly: number, ratePct: number, years: number, taxPct = 0) {
  const n = Math.min(60, Math.max(1, years))
  const rm = Math.pow(1 + ratePct / 100, 1 / 12) - 1
  let v = start
  let paid = start
  let tax = 0
  const perYear: { ar: number; varde: number; insatt: number }[] = []
  for (let y = 1; y <= n; y++) {
    for (let m = 0; m < 12; m++) {
      v = v * (1 + rm) + monthly
      paid += monthly
    }
    const t = (v * taxPct) / 100
    v -= t
    tax += t
    perYear.push({ ar: y, varde: r0(v), insatt: r0(paid) })
  }
  return { slutvarde: r0(v), insatt: r0(paid), avkastning: r0(v - paid + tax), ...(taxPct ? { skatt: r0(tax) } : {}), ar_for_ar: n <= 15 ? perYear : perYear.filter((p) => p.ar % 5 === 0 || p.ar === n) }
}

/** Verktygen som får användas just nu. */
export function availableTools(d: AppData, locked: boolean): ToolDef[] {
  return TOOLS.filter((t) => (!locked || t.shared) && (!t.household || !!d.household))
}

/** Kontrollerar indata mot schemat (typer, enum, obligatoriska fält, inga okända fält). */
export function validateInput(schema: JsonSchema, input: unknown): string | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return 'Indata måste vara ett objekt.'
  const o = input as Record<string, unknown>
  for (const k of schema.required) if (o[k] === undefined || o[k] === null) return `Fältet ${k} saknas.`
  for (const [k, v] of Object.entries(o)) {
    const p = schema.properties[k]
    if (!p) return `Okänt fält: ${k}.`
    if (v === undefined || v === null) continue
    if (p.type === 'string' && typeof v !== 'string') return `${k} ska vara text.`
    if ((p.type === 'number' || p.type === 'integer') && (typeof v !== 'number' || !Number.isFinite(v))) return `${k} ska vara ett tal.`
    if (p.type === 'integer' && !Number.isInteger(v)) return `${k} ska vara ett heltal.`
    if (p.type === 'boolean' && typeof v !== 'boolean') return `${k} ska vara sant eller falskt.`
    if (p.enum && !p.enum.includes(v as string)) return `${k} ska vara något av: ${p.enum.join(', ')}.`
  }
  return null
}

/** Kör ett verktyg. Okända eller otillåtna verktyg och felaktig indata ger ett fel som skickas tillbaka till Claude. */
export function runTool(ctx: ToolCtx, locked: boolean, name: string, input: unknown): { ok: boolean; content: string } {
  const tool = availableTools(ctx.d, locked).find((t) => t.name === name)
  if (!tool) return { ok: false, content: locked && TOOLS.some((t) => t.name === name) ? 'De privata delarna är låsta. Verktyget är inte tillgängligt just nu.' : `Okänt verktyg: ${name}` }
  const err = validateInput(tool.input_schema, input)
  if (err) return { ok: false, content: `Felaktig indata: ${err}` }
  try {
    return { ok: true, content: JSON.stringify(tool.run(ctx, input as Record<string, unknown>)) }
  } catch (e) {
    return { ok: false, content: `Verktyget misslyckades: ${e instanceof Error ? e.message : String(e)}` }
  }
}

/** Visningsnamn i chatten när Claude hämtar data. */
export const TOOL_LABELS: Record<string, string> = {
  ekonomi_oversikt: 'Läser översikten',
  utgifter_per_kategori: 'Räknar utgifter per kategori',
  sok_transaktioner: 'Söker bland transaktionerna',
  storsta_handlare: 'Tittar på största handlarna',
  aterkommande_kostnader: 'Letar återkommande kostnader',
  pension_och_tillgangar: 'Läser pension och sparande',
  gemensam_oversikt: 'Läser den gemensamma ekonomin',
  gemensamma_kostnader: 'Räknar gemensamma kostnader',
  kategorier: 'Läser kategorierna',
  rakna_sparande: 'Räknar på sparande',
  web_search: 'Söker på webben'
}
