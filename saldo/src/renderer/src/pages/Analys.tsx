import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Topbar } from '@/components/layout/Topbar'
import { TipBox, axisProps, gridProps } from '@/components/charts/ChartTooltip'
import { markOngoing, trendStats } from '@/components/charts/CategoryTrend'
import { Sankey } from '@/components/charts/Sankey'
import { Treemap } from '@/components/charts/Treemap'
import { Button, Card, CardTitle, EmptyState, Segmented } from '@/components/ui/primitives'
import { UNCAT, isExpense, isIncome, spendByMain, topMerchants } from '@/lib/analytics'
import { cap, formatNumber, isoDate, monthKey, monthLabel, shiftMonth } from '@/lib/format'
import { useCats, useMoney } from '@/lib/hooks'
import { analysisTx, entries, genitive, incomeAt, whoName, type ShareView, type Who } from '@/lib/household'
import { PALETTE } from '@/lib/palette'
import { useData, useStore } from '@/store'

/** Vad som visas i transaktionslistan efter ett klick i ett diagram. */
interface Filt {
  kind: 'expense' | 'income' | 'flow' // utgifter, inkomster, eller båda (Sparande)
  cats: string[] // huvudkategorier för utgifter, inkomstkategorier för inkomster; tomt = alla
  month: string
  name: string // t.ex. ”Mat och dryck”
  label: string
  at: 'top' | 'sankey' // var listan visas: överst, eller direkt under Sankey-diagrammet
}

const tipTitle = (p: unknown) => {
  const x = p as { key: string; v?: number }
  return cap(monthLabel(x.key)) + (x.v === undefined ? ' (pågår)' : '')
}

export function Analys() {
  return <AnalysView scope="private" />
}

/**
 * Analys av dina transaktioner (privat) eller av den gemensamma ekonomins kostnader (shared). Samma
 * diagram; i den gemensamma visas totalen eller det var och en ska bära, och flödet går från era
 * inkomster efter skatt till de gemensamma kostnaderna.
 */
export function AnalysView({ scope }: { scope: 'private' | 'shared' }) {
  const d = useData()
  const period = useStore((s) => s.period)
  const setPeriod = useStore((s) => s.setPeriod)
  const { kr, axis, hide } = useMoney()
  const c = useCats()
  const shared = scope === 'shared'
  const h = d.household
  const [view, setView] = useState<ShareView>('all')
  const sharedEntries = useMemo(() => (shared && h ? entries(d, c) : []), [shared, h, d, c])
  const entryById = useMemo(() => new Map(sharedEntries.map((e) => [e.key, e])), [sharedEntries])
  const txs = useMemo(() => (shared ? (h ? analysisTx(h, sharedEntries, view) : []) : d.transactions), [shared, h, sharedEntries, view, d.transactions])
  // Från en gemensam rad till avräkningen för månaden.
  const toSettlement = (month: string) => {
    setPeriod(month)
    nav('/gemensamt')
  }
  const [filt, setFilt] = useState<Filt | null>(null)
  const nav = useNavigate()
  const [showAll, setShowAll] = useState(false)
  const filtRef = useRef<HTMLDivElement>(null)
  const expF = (cat: string, month: string, at: Filt['at'] = 'top') => {
    setShowAll(false)
    setFilt({ kind: 'expense', cats: [cat], month, name: c.name(cat), label: `${c.name(cat)} · ${monthLabel(month)}`, at })
  }
  // Rulla fram listan så att den syns direkt efter klicket.
  useEffect(() => {
    if (filt) requestAnimationFrame(() => filtRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))
  }, [filt])
  const [trendSel, setTrendCat] = useState<string>(shared ? '' : 'mat')
  const today = isoDate(new Date())

  const months6 = useMemo(() => Array.from({ length: 6 }, (_, i) => shiftMonth(period, i - 5)), [period])
  const months12 = useMemo(() => Array.from({ length: 12 }, (_, i) => shiftMonth(period, i - 11)), [period])

  // Huvudkategorier som förekommer, sorterade efter total.
  const mains = useMemo(() => {
    const tot = spendByMain(txs, c, months6)
    return [...tot].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([id]) => id)
  }, [txs, c, months6])
  const trendCat = trendSel || mains.find((id) => id !== UNCAT) || 'mat'

  const stack = useMemo(
    () =>
      months6.map((m) => {
        const s = spendByMain(txs, c, [m])
        const row: Record<string, number | string> = { key: m, label: monthLabel(m, 'short') }
        let tot = 0
        mains.forEach((id) => {
          const v = Math.max(0, s.get(id) ?? 0)
          row[id] = v
          tot += v
        })
        row.total = tot
        return row
      }),
    [txs, c, months6, mains]
  )

  // Jämförelse med föregående månad eller samma månad i fjol (till och med samma dag när månaden pågår).
  const [cmpMode, setCmpMode] = useState<'prev' | 'year'>('prev')
  const cmp = useMemo(() => {
    const cur = period === monthKey(today)
    const day = cur ? Number(today.slice(8)) : 31
    const prevKey = shiftMonth(period, cmpMode === 'year' ? -12 : -1)
    const sum = (key: string) => {
      const out = new Map<string, number>()
      txs.forEach((t) => {
        if (monthKey(t.date) !== key || Number(t.date.slice(8)) > day || !isExpense(t, c)) return
        const m = c.main(t.categoryId)?.id ?? UNCAT
        out.set(m, (out.get(m) ?? 0) - t.amount)
      })
      return out
    }
    const a = sum(period)
    const b = sum(prevKey)
    const ids = [...new Set([...a.keys(), ...b.keys()])].sort((x, y) => (a.get(y) ?? 0) - (a.get(x) ?? 0))
    const totA = [...a.values()].reduce((s, v) => s + v, 0)
    const totB = [...b.values()].reduce((s, v) => s + v, 0)
    return { cur, day, prevKey, rows: ids.map((id) => ({ id, a: a.get(id) ?? 0, b: b.get(id) ?? 0 })), totA, totB }
  }, [txs, c, period, today, cmpMode])

  const trend = useMemo(() => {
    // Gemensamt: räkna från första månaden med gemensamma kostnader, inte tomma månader före start.
    const first = shared ? txs.reduce((m, t) => (t.date < m ? t.date : m), '9999').slice(0, 7) : ''
    const vals = markOngoing(months12.filter((m) => m >= first).map((m) => ({ key: m, label: monthLabel(m, 'short'), sum: Math.max(0, spendByMain(txs, c, [m]).get(trendCat) ?? 0) })))
    return { vals, ...trendStats(vals) }
  }, [txs, c, months12, trendCat, shared])

  const tm = useMemo(() => {
    const s = spendByMain(txs, c, [period])
    return [...s].filter(([, v]) => v > 0).map(([id, v]) => ({ id, name: c.name(id), value: v, color: c.hex(id), label: kr(v) }))
  }, [txs, c, period, kr])

  const merch = useMemo(() => topMerchants(txs, c, months12, 8), [txs, c, months12])

  const sk = useMemo(() => {
    const inc = new Map<string, number>()
    // Gemensamt: era inkomster efter skatt enligt Fördelning, i stället för inkomsttransaktioner.
    if (shared && h) (view === 'all' ? (['me', 'partner'] as Who[]) : [view]).forEach((w) => inc.set(w, incomeAt(h, w, `${period}-01`) ?? 0))
    else
      txs.forEach((t) => {
        if (monthKey(t.date) === period && isIncome(t, c)) inc.set(t.categoryId!, (inc.get(t.categoryId!) ?? 0) + t.amount)
      })
    const incName = (id: string) => (shared && h ? whoName(h, id as Who) : c.name(id))
    const totInc = [...inc.values()].reduce((s, v) => s + v, 0)
    const all = [...spendByMain(txs, c, [period])].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])
    // Små poster slås ihop så att etiketterna inte krockar.
    const big = all.filter(([, v], i) => i < 6 || v >= totInc * 0.04)
    const smalls = all.filter((x) => !big.includes(x))
    const exp: [string, number][] = smalls.length > 1 ? [...big, ['__ovr', smalls.reduce((s, [, v]) => s + v, 0)]] : all
    const totExp = exp.reduce((s, [, v]) => s + v, 0)
    const save = totInc - totExp
    const nodes = [
      ...[...inc].map(([id, v]) => ({ id: `in-${id}`, name: incName(id), color: 'var(--text2)', label: kr(v) })),
      { id: 'inc', name: shared ? 'Inkomster efter skatt' : 'Inkomster', color: 'var(--text)', label: kr(totInc) },
      ...(save > 0 ? [{ id: 'spar', name: shared ? 'Kvar efter gemensamt' : 'Sparande', color: PALETTE[4], label: kr(save) }] : []),
      ...exp.map(([id, v]) => ({ id, name: id === '__ovr' ? `Övriga ${smalls.length} kategorier` : c.name(id), color: id === '__ovr' ? PALETTE[9] : c.hex(id), label: kr(v) }))
    ]
    // Utgifter större än inkomsten: skala ned flödet proportionellt så att Sankey går ihop.
    const k = totInc > 0 ? Math.min(1, totInc / Math.max(1, totExp)) : 0
    const links = totInc > 0 ? [...[...inc].map(([id, v]) => ({ source: `in-${id}`, target: 'inc', value: v })), ...(save > 0 ? [{ source: 'inc', target: 'spar', value: save }] : []), ...exp.map(([id, v]) => ({ source: 'inc', target: id, value: v * k }))] : []
    return { nodes, links, save, totInc, smalls: smalls.length > 1 ? smalls.map(([id]) => id) : [], totExp, incIds: [...inc.keys()] }
  }, [txs, c, period, kr, shared, h, view])

  const filtMatch = useCallback(
    (t: (typeof txs)[number], f: Filt) => {
      if (f.kind === 'income') return isIncome(t, c) && (!f.cats.length || f.cats.includes(t.categoryId!))
      if (f.kind === 'flow') return isIncome(t, c) || isExpense(t, c)
      return isExpense(t, c) && (!f.cats.length || f.cats.includes(c.main(t.categoryId)?.id ?? UNCAT))
    },
    [c]
  )
  const filtRows = useMemo(() => {
    if (!filt) return []
    return txs.filter((t) => monthKey(t.date) === filt.month && filtMatch(t, filt)).sort((a, b) => (a.date < b.date ? 1 : -1))
  }, [filt, txs, filtMatch])
  // Samma urval över tid: summa per månad (utgifter positiva, Sparande = inkomster minus utgifter).
  const [span, setSpan] = useState<12 | 24 | 0>(24)
  const filtSeries = useMemo(() => {
    if (!filt) return []
    const per = new Map<string, number>()
    let first = filt.month
    for (const t of txs) {
      if (!filtMatch(t, filt)) continue
      const m = monthKey(t.date)
      if (m < first) first = m
      const v = filt.kind === 'expense' ? -t.amount : t.amount
      per.set(m, (per.get(m) ?? 0) + v)
    }
    const last = [...per.keys(), period].sort().pop()!
    const keys: string[] = []
    for (let m = first; m <= last; m = shiftMonth(m, 1)) keys.push(m)
    const ks = span ? keys.slice(-span) : keys
    return markOngoing(ks.map((k) => ({ key: k, label: monthLabel(k, 'short'), sum: Math.round(per.get(k) ?? 0) })))
  }, [filt, txs, filtMatch, period, span])

  if (shared && !txs.length)
    return (
      <>
        <Topbar title="Gemensam analys" showPeriod />
        <main className="p-7">
          <EmptyState icon="chart" title={h ? 'Inga gemensamma kostnader än' : 'Den gemensamma ekonomin är inte startad'} actions={<Link className="btn btn-primary h-8" to="/gemensamt">{h ? 'Till avräkningen' : 'Kom igång'}</Link>}>
            När ni har gemensamma kostnader visas de per kategori, trender, största handlare och hur stor del av era inkomster de tar här.
          </EmptyState>
        </main>
      </>
    )
  if (!txs.length)
    return (
      <>
        <Topbar title="Analys" showPeriod />
        <main className="p-7">
          <EmptyState icon="chart" title="Inget att analysera än" actions={<Link className="btn btn-primary h-8" to="/import">Importera fil</Link>}>
            När du har transaktioner visas utgifter per kategori, trender, största handlare och flödet från inkomst till utgifter här.
          </EmptyState>
        </main>
      </>
    )

  // Klick i Sankey: inkomstkälla, Inkomster, Sparande, en utgiftskategori eller ”Övriga”.
  const pickSankey = (id: string) => {
    setShowAll(false)
    const mk = (kind: Filt['kind'], cats: string[], label: string) => setFilt({ kind, cats, month: period, name: label, label: `${label} · ${monthLabel(period)}`, at: 'sankey' })
    // Gemensamt finns inga inkomsttransaktioner: inkomstsidan visar alla gemensamma kostnader.
    if (shared && (id.startsWith('in-') || id === 'inc' || id === 'spar')) return mk('expense', [], 'Alla gemensamma kostnader')
    if (id.startsWith('in-')) mk('income', [id.slice(3)], c.name(id.slice(3)))
    else if (id === 'inc') mk('income', [], 'Alla inkomster')
    else if (id === 'spar') mk('flow', [], 'Inkomster och utgifter')
    else if (id === '__ovr') mk('expense', sk.smalls, `Övriga ${sk.smalls.length} kategorier`)
    else expF(id, period, 'sankey')
  }
  const sankeySel = !filt ? undefined : filt.kind === 'income' ? (filt.cats.length ? filt.cats.map((x) => `in-${x}`) : ['inc', ...sk.incIds.map((x) => `in-${x}`)]) : filt.kind === 'flow' ? ['spar', 'inc'] : filt.cats.length > 1 ? ['__ovr'] : filt.cats

  const filtSum = filtRows.reduce((s, t) => s + t.amount, 0)
  const LIMIT = 8
  const filtCard = filt && (
    <div ref={filtRef} className="scroll-mt-4">
      <Card className="border-accent px-4 py-3" aria-label="Filtrerade transaktioner">
        <div className="flex items-center gap-2.5">
          <span className="chip border-transparent bg-accent-soft font-semibold text-accent">{filt.label}</span>
          <span className="num flex-1 text-[12.5px] text-text2">
            {filtRows.length} {shared ? (filtRows.length === 1 ? 'post' : 'poster') : filtRows.length === 1 ? 'transaktion' : 'transaktioner'} · {kr(filtSum, { decimals: 2, sign: true })}
            {filt.kind === 'flow' && ` · sparande ${kr(sk.save)}`}
          </span>
          {shared ? (
            <Button onClick={() => toSettlement(filt.month)}>Visa i avräkningen</Button>
          ) : (
            <Link className="btn" to={`/transaktioner?manad=${filt.month}${filt.cats.length === 1 ? `&kategori=${filt.cats[0]}` : filt.kind === 'income' && !filt.cats.length ? '&kategori=ink' : ''}`}>
              Öppna i Transaktioner
            </Link>
          )}
          <Button onClick={() => setFilt(null)}>Stäng</Button>
        </div>
        {filtSeries.length > 1 && (() => {
          const { avg, ongoing } = trendStats(filtSeries)
          const cur = filtSeries.find((p) => p.key === filt.month)
          const col = filt.kind === 'expense' && filt.cats.length === 1 ? c.hex(filt.cats[0]) : filt.kind === 'expense' ? PALETTE[9] : 'var(--pos)'
          const what = filt.kind === 'expense' ? 'Utgifter' : filt.kind === 'income' ? 'Inkomster' : 'Sparande'
          return (
            <div className="mt-3 border-b border-line pb-2" aria-label={`${filt.name} över tid`}>
              <div className="flex items-baseline gap-3 text-[12.5px]">
                <span className="font-semibold">{filt.name} över tid</span>
                <span className="num text-text2">snitt {kr(avg)} per månad{ongoing ? ' (hela månader)' : ''}</span>
                <span className="flex-1" />
                <Segmented
                  label="Tidsperiod"
                  value={String(span)}
                  onChange={(v) => setSpan(Number(v) as 12 | 24 | 0)}
                  options={[
                    { value: '12', label: '12 mån' },
                    { value: '24', label: '24 mån' },
                    { value: '0', label: 'Allt' }
                  ]}
                />
              </div>
              <div className="mt-1.5 h-[150px]">
                <ResponsiveContainer>
                  <LineChart
                    data={filtSeries}
                    margin={{ top: 8, right: 12, bottom: 0, left: 4 }}
                    onClick={(e) => {
                      const k = (e?.activePayload?.[0]?.payload as { key: string } | undefined)?.key
                      if (k) setFilt({ ...filt, month: k, label: `${filt.name} · ${monthLabel(k)}` })
                    }}
                    style={{ cursor: 'pointer' }}
                  >
                    <CartesianGrid {...gridProps} />
                    <XAxis dataKey="key" {...axisProps} tickFormatter={(k: string) => (k.endsWith('-01') ? k.slice(0, 4) : monthLabel(k, 'short'))} interval={filtSeries.length > 14 ? Math.ceil(filtSeries.length / 12) - 1 : 0} />
                    <YAxis {...axisProps} width={44} tickFormatter={axis} />
                    <Tooltip
                      cursor={{ stroke: 'var(--line)' }}
                      content={({ active, payload }) =>
                        active && payload?.length ? (
                          <TipBox title={tipTitle(payload[0].payload)} rows={[{ label: what, value: kr((payload[0].payload as { sum: number }).sum), color: col }]} foot={{ label: 'Klicka', value: 'visa månaden' }} />
                        ) : null
                      }
                    />
                    <ReferenceLine y={avg} stroke="var(--text3)" strokeDasharray="4 4" />
                    <Line dataKey="v" stroke={col} strokeWidth={2} dot={{ r: 2.5, fill: col, strokeWidth: 0 }} activeDot={{ r: 4 }} isAnimationActive={false} />
                    {ongoing && <Line dataKey="p" stroke={col} strokeWidth={2} strokeDasharray="3 3" strokeOpacity={0.6} dot={{ r: 2.5, fill: 'var(--surface)', stroke: col, strokeWidth: 1.5 }} activeDot={{ r: 4 }} isAnimationActive={false} />}
                    {cur && <ReferenceDot x={cur.key} y={cur.sum} r={5} fill={col} stroke="var(--surface)" strokeWidth={2} />}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          )
        })()}
        {filtRows.length === 0 ? (
          <div className="mt-2 text-[12.5px] text-text2">Inga transaktioner.</div>
        ) : (
          <table className="mt-2 w-full border-collapse">
            <tbody>
              {(showAll ? filtRows : filtRows.slice(0, LIMIT)).map((t) => (
                <tr key={t.id} className="cursor-pointer hover:bg-surface2" onClick={() => (shared ? toSettlement(monthKey(t.date)) : nav(`/transaktioner?tx=${t.id}&manad=${monthKey(t.date)}`))} title={shared ? 'Visa månaden i avräkningen' : 'Öppna transaktionen'}>
                  <td className="td num h-[30px] w-[100px] pl-0 text-text2">{t.date}</td>
                  <td className="td h-[30px]">{t.description}</td>
                  {shared && h && <td className="td h-[30px] text-text2">{whoName(h, entryById.get(t.id)?.paidBy ?? 'me')}</td>}
                  <td className="td h-[30px] text-text2">
                    <span className="mr-1.5 inline-block h-2 w-2 rounded-sm" style={{ background: c.hex(t.categoryId ?? UNCAT) }} />
                    {c.name(t.categoryId)}
                  </td>
                  <td className="td num h-[30px] pr-0 text-right" style={{ color: t.amount > 0 ? 'var(--pos)' : undefined }}>
                    {kr(t.amount, { decimals: 2, sign: true })}
                  </td>
                </tr>
              ))}
              {filtRows.length > LIMIT && (
                <tr>
                  <td colSpan={shared ? 5 : 4} className="td h-[30px] pl-0">
                    <button type="button" className="cursor-pointer border-0 bg-transparent p-0 text-[12.5px] text-accent" onClick={() => setShowAll(!showAll)}>
                      {showAll ? 'Visa färre' : `Visa alla ${filtRows.length}`}
                    </button>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  )

  const pct = (a: number, b: number) => (b ? Math.round(((a - b) / b) * 1000) / 10 : 0)
  const deltaStr = (p: number) => (p > 0 ? '+' : p < 0 ? '−' : '±') + formatNumber(Math.abs(p), Math.abs(p) >= 10 ? 0 : 1) + ' %'
  const totP = pct(cmp.totA, cmp.totB)
  const op = (id: string, m?: string) => (filt && filt.kind === 'expense' && (!filt.cats.includes(id) || (m && filt.month !== m)) ? 0.35 : 1)

  return (
    <>
      <Topbar title={shared ? 'Gemensam analys' : 'Analys'} showPeriod />
      <main className="flex flex-1 flex-col gap-4 overflow-auto px-6 pb-7 pt-4 [&>*]:shrink-0">
        {shared && h && (
          <div className="flex items-center gap-3 text-[12.5px] text-text2">
            <Segmented
              label="Visa belopp"
              value={view}
              onChange={(v) => (setView(v as ShareView), setFilt(null))}
              options={[
                { value: 'all', label: 'Totalt' },
                { value: 'me', label: `${genitive(h.myName)} del` },
                { value: 'partner', label: `${genitive(h.partnerName)} del` }
              ]}
            />
            <span>{view === 'all' ? 'Alla gemensamma kostnader, oavsett vem som betalat.' : `Det ${whoName(h, view)} ska bära efter fördelningen, oavsett vem som betalat.`}</span>
          </div>
        )}
        {filt?.at === 'top' && filtCard}

        {/* Jämförelsen behöver minst 390 px för belopp och ändring; diagrammet tar resten. */}
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(390px,1fr)] gap-4">
          <Card className="min-w-0 px-[18px] py-4" aria-label="Utgifter per kategori och månad">
            <CardTitle right={<span className="text-label text-text3">Klicka på en del för att se {shared ? 'kostnaderna' : 'transaktionerna'}</span>}>{shared ? 'Gemensamma kostnader' : 'Utgifter'} per kategori och månad</CardTitle>
            <div className="mt-3.5 h-[232px]">
              <ResponsiveContainer>
                <BarChart data={stack} barCategoryGap="22%" margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="label" {...axisProps} tick={(p) => <MonthTick {...p} totals={stack.map((s) => (hide ? '••••' : `${formatNumber(Number(s.total) / 1000, 1)} tkr`))} />} height={34} interval={0} />
                  <YAxis {...axisProps} width={44} tickFormatter={axis} />
                  <Tooltip
                    cursor={{ fill: 'var(--surface2)' }}
                    shared={false}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null
                      const p = payload[0]
                      const row = p.payload as Record<string, number | string>
                      const id = String(p.dataKey)
                      const v = Number(row[id])
                      return <TipBox title={c.name(id)} rows={[{ label: cap(monthLabel(String(row.key))), value: kr(v), color: c.hex(id) }, { label: 'Andel av månaden', value: `${Math.round((v / Number(row.total)) * 100)} %` }]} />
                    }}
                  />
                  {mains.map((id, i) => (
                    <Bar
                      key={id}
                      dataKey={id}
                      stackId="a"
                      fill={c.hex(id)}
                      stroke="var(--surface)"
                      strokeWidth={1}
                      radius={i === mains.length - 1 ? [3, 3, 0, 0] : 0}
                      cursor="pointer"
                      onClick={(e: { payload?: { key: string } }) => e.payload && expF(id, e.payload.key)}
                      isAnimationActive={false}
                      shape={(props: unknown) => {
                        const p = props as { x: number; y: number; width: number; height: number; fill: string; payload: { key: string } }
                        return <rect x={p.x} y={p.y} width={p.width} height={Math.max(0, p.height)} fill={p.fill} opacity={op(id, p.payload.key)} stroke="var(--surface)" strokeWidth={1} />
                      }}
                    />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-3 flex flex-wrap gap-x-3.5 gap-y-1.5">
              {mains.map((id) => (
                <span key={id} className="flex items-center gap-1.5 text-label text-text2">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: c.hex(id) }} />
                  {c.name(id)}
                </span>
              ))}
            </div>
          </Card>
          <Card className="min-w-0 px-[18px] py-4" aria-label="Jämförelse med föregående period">
            <div className="flex items-center gap-2">
              <h2 className="m-0 flex-1 text-[13px] font-semibold">
                {cap(monthLabel(period, 'name'))} mot {cmpMode === 'year' ? `${monthLabel(cmp.prevKey, 'short')} ${cmp.prevKey.slice(0, 4)}` : monthLabel(cmp.prevKey, 'name')}
              </h2>
              <Segmented
                label="Jämför med"
                value={cmpMode}
                onChange={setCmpMode}
                options={[
                  { value: 'prev', label: 'Förra mån' },
                  { value: 'year', label: 'I fjol' }
                ]}
              />
            </div>
            <div className="mt-0.5 text-label text-text3">
              {cmp.cur ? `Till och med dag ${cmp.day} i båda månaderna` : 'Hela månaderna'}
              {cmp.totB === 0 ? ' · inga utgifter att jämföra med' : ''}
            </div>
            {/* Fast layout: kategorinamnet kortas, så att beloppen och ändringen alltid ryms i kortet. */}
            <table className="mt-2.5 w-full table-fixed border-collapse">
              <colgroup>
                <col />
                <col className="w-[23%]" />
                <col className="w-[23%]" />
                <col className="w-[17%]" />
              </colgroup>
              <thead>
                <tr>
                  <th className="th pl-0">Kategori</th>
                  <th className="th px-1.5 text-right">{cap(monthLabel(period, 'short'))}</th>
                  <th className="th px-1.5 text-right">{cap(monthLabel(cmp.prevKey, 'short'))}{cmpMode === 'year' ? ` ${cmp.prevKey.slice(2, 4)}` : ''}</th>
                  <th className="th pl-1.5 pr-0 text-right">Ändring</th>
                </tr>
              </thead>
              <tbody>
                {cmp.rows.slice(0, 8).map((r) => {
                  const p = pct(r.a, r.b)
                  return (
                    <tr key={r.id} className="cursor-pointer hover:bg-surface2" onClick={() => expF(r.id, period)}>
                      <td className="td h-8 truncate pl-0 pr-1.5" title={c.name(r.id)}>
                        <span className="mr-2 inline-block h-2 w-2 rounded-sm" style={{ background: c.hex(r.id) }} />
                        {c.name(r.id)}
                      </td>
                      <td className="td num h-8 truncate px-1.5 text-right">{kr(r.a)}</td>
                      <td className="td num h-8 truncate px-1.5 text-right text-text2">{kr(r.b)}</td>
                      <td className="td num h-8 pl-1.5 pr-0 text-right font-medium" style={{ color: !r.b ? 'var(--text3)' : p > 3 ? 'var(--neg)' : p < -3 ? 'var(--pos)' : 'var(--text2)' }}>
                        {r.b ? deltaStr(p) : 'ny'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <div className="num mt-2.5 flex justify-between font-semibold">
              <span>Totalt</span>
              <span>
                {kr(cmp.totA)} <span style={{ color: totP > 0 ? 'var(--neg)' : 'var(--pos)' }}>{deltaStr(totP)}</span>
              </span>
            </div>
          </Card>
        </div>

        <div className="grid grid-cols-3 gap-4">
          <Card className="px-[18px] py-4" aria-label="Trend för vald kategori">
            <div className="flex items-center gap-2">
              <h2 className="m-0 flex-1 text-[13px] font-semibold">Trend</h2>
              <label>
                <span className="sr-only">Kategori</span>
                <select className="f" value={trendCat} onChange={(e) => setTrendCat(e.target.value)}>
                  {c.cats.filter((x) => !x.parentId && x.type === 'utgift' && !x.excluded).map((x) => (
                    <option key={x.id} value={x.id}>{x.name}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="num mt-2.5 text-[22px] font-semibold">
              {kr(trend.avg)} <span className="text-label font-normal text-text2">snitt per månad{trend.ongoing ? ' (hela månader)' : ''}</span>
            </div>
            <div className="mt-2.5 h-[140px]">
              <ResponsiveContainer>
                <AreaChart data={trend.vals} margin={{ top: 6, right: 12, bottom: 0, left: 12 }} onClick={(e) => e?.activePayload && expF(trendCat, (e.activePayload[0].payload as { key: string }).key)}>
                  <XAxis dataKey="label" {...axisProps} interval={2} />
                  <Tooltip cursor={{ stroke: 'var(--line)' }} content={({ active, payload }) => (active && payload?.length ? <TipBox title={tipTitle(payload[0].payload)} rows={[{ label: c.name(trendCat), value: kr((payload[0].payload as { sum: number }).sum), color: c.hex(trendCat) }]} /> : null)} />
                  <ReferenceLine y={trend.avg} stroke="var(--text3)" strokeDasharray="4 4" />
                  <Area dataKey="v" stroke={c.hex(trendCat)} strokeWidth={2} fill={c.hex(trendCat)} fillOpacity={0.12} isAnimationActive={false} />
                  {trend.ongoing && <Area dataKey="p" stroke={c.hex(trendCat)} strokeWidth={2} strokeDasharray="3 3" strokeOpacity={0.6} fill={c.hex(trendCat)} fillOpacity={0.05} isAnimationActive={false} />}
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </Card>
          <Card className="px-[18px] py-4" aria-label={`Fördelning ${monthLabel(period, 'name')}`}>
            <h2 className="mb-3 mt-0 text-[13px] font-semibold">Fördelning · {monthLabel(period, 'name')}</h2>
            {tm.length ? <Treemap data={tm} height={200} onPick={(id) => expF(id, period)} tip={(t) => `${t.name} ${t.label}`} /> : <div className="text-text2">Inga utgifter.</div>}
          </Card>
          <Card className="px-[18px] py-4" aria-label="Största handlare">
            <h2 className="mb-2.5 mt-0 text-[13px] font-semibold">Största handlare · 12 månader</h2>
            <div className="flex flex-col gap-[7px]">
              {merch.map((m) => {
                const body = (
                  <>
                    <span className="truncate">
                      {m.name} <span className="text-small text-text3">· {m.count} köp</span>
                    </span>
                    <span className="num font-medium">{kr(m.amount)}</span>
                    <span aria-hidden="true" className="col-span-2 h-[3px] rounded-sm bg-surface2">
                      <span className="block h-[3px] rounded-sm" style={{ width: `${(m.amount / merch[0].amount) * 100}%`, background: c.hex(m.categoryId) }} />
                    </span>
                  </>
                )
                const cls = 'grid grid-cols-[1fr_auto] gap-x-2.5 gap-y-0.5 text-[12.5px] text-text no-underline'
                return shared ? (
                  <div key={m.name} className={cls}>{body}</div>
                ) : (
                  <Link key={m.name} to={`/transaktioner?q=${encodeURIComponent(m.name)}`} className={cls}>{body}</Link>
                )
              })}
            </div>
          </Card>
        </div>

        <Card className="px-[18px] py-4" aria-label="Från inkomster till kategorier">
          <CardTitle right={<span className="text-label text-text3">{shared ? 'Inkomst efter skatt enligt Fördelning · klicka för att se kostnaderna' : 'Sparande = inkomst minus utgifter · klicka för att se transaktionerna'}</span>}>
            {shared ? 'Från inkomst till gemensamma kostnader' : 'Från inkomst till kategorier'} · {monthLabel(period, 'name')}
          </CardTitle>
          <div className="mt-4">
            <Sankey nodes={sk.nodes} links={sk.links} height={260} selected={filt?.at === 'sankey' ? sankeySel : undefined} onPick={pickSankey} />
          </div>
        </Card>
        {filt?.at === 'sankey' && filtCard}
      </main>
    </>
  )
}

function MonthTick(p: { x?: number; y?: number; payload?: { value: string; index: number }; totals: string[] }) {
  return (
    <g transform={`translate(${p.x},${p.y})`}>
      <text y={10} textAnchor="middle" fontSize={11} fill="var(--text3)">
        {p.payload?.value}
      </text>
      <text y={24} textAnchor="middle" fontSize={11} fill="var(--text2)" style={{ fontVariantNumeric: 'tabular-nums' }}>
        {p.totals[p.payload?.index ?? 0]}
      </text>
    </g>
  )
}
