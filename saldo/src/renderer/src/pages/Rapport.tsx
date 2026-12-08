import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts'
import { Topbar } from '@/components/layout/Topbar'
import { axisProps, gridProps } from '@/components/charts/ChartTooltip'
import { Logo } from '@/components/layout/Sidebar'
import { Icon } from '@/components/ui/icon'
import { Button, EmptyState } from '@/components/ui/primitives'
import { toastError, toastOk } from '@/components/ui/toast'
import { cap, formatNumber, isoDate, monthKey, monthLabel } from '@/lib/format'
import { useCats, useMoney } from '@/lib/hooks'
import { useInsights } from '@/lib/insights'
import { monthReport } from '@/lib/report'
import { useData, useStore } from '@/store'

const W = 680

/** Månadsrapport: en sida att läsa eller spara som PDF. */
export function Rapport() {
  const d = useData()
  const period = useStore((s) => s.period)
  const profile = useStore((s) => s.profile)
  const { kr, axis, hide } = useMoney()
  const c = useCats()
  const { rec, today } = useInsights()
  const r = useMemo(() => monthReport(d, c, rec, period, today, c.name), [d, c, rec, period, today])
  const [saving, setSaving] = useState(false)
  const ongoing = period === monthKey(today)

  const exportPdf = async () => {
    if (!window.saldo) {
      window.print()
      return
    }
    setSaving(true)
    // PDF:en blir alltid ljus, oavsett tema.
    const root = document.documentElement
    const wasDark = root.classList.contains('dark')
    root.classList.remove('dark')
    try {
      const p = await window.saldo.saveReportPdf(`Saldo-rapport-${period}.pdf`)
      if (p) toastOk('Rapporten är sparad som PDF. Filen är inte krypterad.')
    } catch (e) {
      const m = e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : ''
      toastError(m && !/Ogiltiga/.test(m) ? m : 'Rapporten kunde inte sparas.')
    } finally {
      if (wasDark) root.classList.add('dark')
      setSaving(false)
    }
  }

  const delta = (a: number, b: number, goodWhenLower = true) => {
    if (!b) return <span className="text-text3">–</span>
    const p = ((a - b) / b) * 100
    const bad = goodWhenLower ? p > 3 : p < -3
    const good = goodWhenLower ? p < -3 : p > 3
    return (
      <span style={{ color: bad ? 'var(--neg)' : good ? 'var(--pos)' : 'var(--text2)' }}>
        {p >= 0 ? '+' : '−'}
        {formatNumber(Math.abs(p), 0)} %
      </span>
    )
  }

  if (!d.transactions.length) {
    return (
      <>
        <Topbar title="Månadsrapport" showPeriod />
        <main className="flex flex-1 flex-col gap-4 overflow-auto px-7 pb-7 pt-5">
          <EmptyState icon="report" title="Ingen rapport än">
            Rapporten sammanfattar en månad när det finns transaktioner. Koppla banken eller importera en fil först.
          </EmptyState>
        </main>
      </>
    )
  }

  const kpis = [
    { label: 'Inkomster', a: r.cur.inc, b: r.prev.inc, y: r.lastYear.inc, lower: false },
    { label: 'Utgifter', a: r.cur.exp, b: r.prev.exp, y: r.lastYear.exp, lower: true },
    { label: 'Netto', a: r.cur.net, b: r.prev.net, y: r.lastYear.net, lower: false }
  ]

  return (
    <>
      <Topbar title="Månadsrapport" showPeriod />
      <main className="print-root flex flex-1 flex-col items-center overflow-auto bg-bg px-7 pb-10 pt-5">
        <div className="no-print mb-3 flex w-[760px] items-center gap-2 text-label text-text2">
          <span className="flex-1">{hide ? 'Beloppen är dolda och blir dolda även i PDF:en.' : ongoing ? 'Månaden pågår: siffrorna gäller till och med i dag.' : 'Sammanfattning av hela månaden.'}</span>
          <Button variant="primary" onClick={exportPdf} disabled={saving}>
            <Icon name="download" size={14} /> {saving ? 'Sparar…' : 'Spara som PDF'}
          </Button>
        </div>
        <article className="report-paper w-[760px] rounded-xl border border-line bg-surface px-10 py-9" aria-label={`Månadsrapport ${monthLabel(period)}`}>
          <header className="flex items-center gap-3 border-b border-line pb-4">
            <Logo size={30} />
            <div className="flex-1">
              <h1 className="m-0 text-[22px] font-[650]">Månadsrapport · {cap(monthLabel(period))}</h1>
              <div className="text-label text-text2">
                {profile?.name ? `${profile.name} · ` : ''}Skapad {isoDate(new Date())}
                {ongoing ? ' · månaden pågår' : ''}
              </div>
            </div>
          </header>

          <section className="mt-5">
            <h2 className="m-0 text-[14px] font-semibold">Sammanfattning</h2>
            <ul className="num mb-0 mt-2 flex flex-col gap-1.5 pl-5 text-[13px] leading-snug">
              {(hide ? ['Beloppen är dolda. Visa belopp för att se sammanfattningen.'] : r.bullets).map((b, i) => (
                <li key={i}>{b}</li>
              ))}
            </ul>
          </section>

          <section className="mt-6">
            <table className="num w-full border-collapse text-[13px]">
              <thead>
                <tr>
                  <th className="th pl-0" />
                  <th className="th text-right">{cap(monthLabel(period, 'short'))}</th>
                  <th className="th text-right">Mot {monthLabel(r.prevKey, 'short')}</th>
                  <th className="th pr-0 text-right">Mot {monthLabel(r.yearKey, 'short')} {r.yearKey.slice(2, 4)}</th>
                </tr>
              </thead>
              <tbody>
                {kpis.map((k) => (
                  <tr key={k.label}>
                    <td className="td h-9 pl-0 font-medium">{k.label}</td>
                    <td className="td h-9 text-right font-semibold">{k.label === 'Netto' ? kr(k.a, { sign: true }) : kr(k.a)}</td>
                    <td className="td h-9 text-right">{k.label === 'Netto' ? <span className="text-text2">{kr(k.a - k.b, { sign: true })}</span> : delta(k.a, k.b, k.lower)}</td>
                    <td className="td h-9 pr-0 text-right">{k.label === 'Netto' ? <span className="text-text2">{kr(k.a - k.y, { sign: true })}</span> : delta(k.a, k.y, k.lower)}</td>
                  </tr>
                ))}
                <tr>
                  <td className="td h-9 pl-0 font-medium">Sparkvot</td>
                  <td className="td h-9 text-right font-semibold">{r.rate === null ? '–' : `${formatNumber(r.rate, 0)} %`}</td>
                  <td className="td h-9" colSpan={2} />
                </tr>
              </tbody>
            </table>
          </section>

          <section className="mt-6 break-inside-avoid">
            <h2 className="m-0 text-[14px] font-semibold">Inkomster och utgifter, 12 månader</h2>
            <BarChart width={W} height={170} data={r.flows12.map((f) => ({ ...f, label: monthLabel(f.key, 'short') }))} barGap={2} margin={{ top: 10, right: 0, bottom: 0, left: 0 }}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="label" {...axisProps} />
              <YAxis {...axisProps} width={44} tickFormatter={axis} />
              <Bar dataKey="inc" fill="var(--pos)" radius={[2, 2, 0, 0]} maxBarSize={12} isAnimationActive={false} />
              <Bar dataKey="exp" fill="var(--neg)" fillOpacity={0.85} radius={[2, 2, 0, 0]} maxBarSize={12} isAnimationActive={false} />
            </BarChart>
          </section>

          <section className="mt-6">
            <h2 className="m-0 text-[14px] font-semibold">Utgifter per kategori</h2>
            <table className="num mt-2 w-full border-collapse text-[12.5px]">
              <thead>
                <tr>
                  <th className="th pl-0">Kategori</th>
                  <th className="th text-right">{cap(monthLabel(period, 'short'))}</th>
                  <th className="th text-right">{cap(monthLabel(r.prevKey, 'short'))}</th>
                  <th className="th text-right">Förändring</th>
                  <th className="th text-right">
                    {cap(monthLabel(r.yearKey, 'short'))} {r.yearKey.slice(2, 4)}
                  </th>
                  <th className="th pr-0 text-right">Mot i fjol</th>
                </tr>
              </thead>
              <tbody>
                {r.cats.map((x) => (
                  <tr key={x.id} className="break-inside-avoid">
                    <td className="td h-8 pl-0">
                      <span className="mr-2 inline-block h-2 w-2 rounded-sm" style={{ background: c.hex(x.id) }} />
                      {c.name(x.id)}
                    </td>
                    <td className="td h-8 text-right font-medium">{kr(x.cur)}</td>
                    <td className="td h-8 text-right text-text2">{kr(x.prev)}</td>
                    <td className="td h-8 text-right">{delta(x.cur, x.prev)}</td>
                    <td className="td h-8 text-right text-text2">{kr(x.lastYear)}</td>
                    <td className="td h-8 pr-0 text-right">{delta(x.cur, x.lastYear)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <div className="mt-6 grid grid-cols-2 gap-8">
            <section className="break-inside-avoid">
              <h2 className="m-0 text-[14px] font-semibold">Största utgifterna</h2>
              <table className="num mt-2 w-full border-collapse text-[12.5px]">
                <tbody>
                  {r.biggest.map((t) => (
                    <tr key={t.id}>
                      <td className="td h-8 w-[78px] pl-0 text-text2">{t.date}</td>
                      <td className="td h-8 max-w-[160px] truncate">{t.description}</td>
                      <td className="td h-8 pr-0 text-right font-medium">{kr(-t.amount)}</td>
                    </tr>
                  ))}
                  {!r.biggest.length && (
                    <tr>
                      <td className="td pl-0 text-text2">Inga utgifter.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </section>
            <section className="break-inside-avoid">
              <h2 className="m-0 text-[14px] font-semibold">Återkommande och förmögenhet</h2>
              <dl className="num mt-2 grid grid-cols-[1fr_auto] gap-x-3 gap-y-2 text-[12.5px]">
                <dt className="text-text2">Fasta kostnader per månad</dt>
                <dd className="m-0 text-right">{kr(r.recurringMonthly)}</dd>
                <dt className="text-text2">Nya återkommande</dt>
                <dd className="m-0 text-right">{r.newRec.length ? r.newRec.map((x) => x.name).join(', ') : 'inga'}</dd>
                <dt className="text-text2">Prishöjningar</dt>
                <dd className="m-0 text-right">{r.raised.length ? r.raised.map((x) => x.name).join(', ') : 'inga'}</dd>
                {r.netWorth && (
                  <>
                    <dt className="text-text2">Nettoförmögenhet, utan pension</dt>
                    <dd className="m-0 text-right">{kr(r.netWorth.end)}</dd>
                    <dt className="text-text2">Förändring under månaden</dt>
                    <dd className="m-0 text-right" style={{ color: r.netWorth.change >= 0 ? 'var(--pos)' : 'var(--neg)' }}>
                      {kr(r.netWorth.change, { sign: true })}
                    </dd>
                  </>
                )}
              </dl>
            </section>
          </div>

          <footer className="mt-8 border-t border-line pt-3 text-[11px] text-text3">
            Skapad i Saldo på den här datorn. Överföringar mellan egna konton räknas inte som inkomster eller utgifter. Nettoförmögenheten bygger på kontosaldon och de värden du har angett för sparande, bostad och lån.
          </footer>
        </article>
      </main>
    </>
  )
}
