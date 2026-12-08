import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Topbar } from '@/components/layout/Topbar'
import { Button, Card, CardTitle, EmptyState, Segmented } from '@/components/ui/primitives'
import { toastOk } from '@/components/ui/toast'
import { addDays, cap, daysBetween, shortDay } from '@/lib/format'
import { useCats, useMoney } from '@/lib/hooks'
import { useInsights } from '@/lib/insights'
import { upcoming, type Recurring } from '@/lib/recurring'
import { useData, useStore } from '@/store'

type View = 'expense' | 'income' | 'ended'

const CAD: Record<Recurring['cadence'], string> = { vecka: 'Varje vecka', månad: 'Varje månad', kvartal: 'Varje kvartal', halvår: 'Varje halvår', år: 'Varje år' }

/** Återkommande betalningar (prenumerationer, räkningar) och inkomster, hittade automatiskt. */
export function Aterkommande() {
  const d = useData()
  const update = useStore((s) => s.update)
  const { kr } = useMoney()
  const c = useCats()
  const { rec, today } = useInsights()
  const [view, setView] = useState<View>('expense')

  const exp = rec.filter((r) => r.kind === 'expense' && r.active)
  const inc = rec.filter((r) => r.kind === 'income' && r.active)
  const ended = rec.filter((r) => !r.active)
  const rows = view === 'expense' ? exp : view === 'income' ? inc : ended
  const monthlyExp = exp.reduce((s, r) => s + r.monthly, 0)
  const monthlyInc = inc.reduce((s, r) => s + r.monthly, 0)
  const subs = exp.filter((r) => !r.variable && r.avg < 1000 && (r.cadence === 'månad' || r.cadence === 'år'))
  const raised = exp.filter((r) => r.priceChange && r.priceChange.to > r.priceChange.from)
  const next30 = useMemo(() => upcoming(rec, today, addDays(today, 30)), [rec, today])
  const ignored = d.recurringIgnore ?? []

  const ignore = (r: Recurring) => {
    update((x) => {
      x.recurringIgnore = [...new Set([...(x.recurringIgnore ?? []), r.key])]
    }, `Dölj ${r.name}`)
    toastOk(`${r.name} räknas inte längre som återkommande. Ångra med ⌘Z.`)
  }

  if (!d.transactions.length) {
    return (
      <>
        <Topbar title="Återkommande" />
        <main className="flex flex-1 flex-col gap-4 overflow-auto px-7 pb-7 pt-5">
          <EmptyState icon="repeat" title="Inga återkommande betalningar än">
            När du har kopplat banken eller importerat några månaders transaktioner hittar Saldo prenumerationer, räkningar och lön automatiskt.
          </EmptyState>
        </main>
      </>
    )
  }

  return (
    <>
      <Topbar title="Återkommande" />
      <main className="flex flex-1 flex-col gap-4 overflow-auto px-7 pb-7 pt-5 [&>*]:shrink-0">
        <div className="grid grid-cols-4 gap-4">
          <Kpi label="Fasta kostnader per månad" value={kr(monthlyExp)} sub={`${kr(monthlyExp * 12)} per år · ${exp.length} poster`} />
          <Kpi label="Prenumerationer" value={kr(subs.reduce((s, r) => s + r.monthly, 0))} sub={`per månad · ${subs.length} st, ${kr(subs.reduce((s, r) => s + r.yearly, 0))} per år`} />
          <Kpi label="Återkommande inkomster" value={kr(monthlyInc)} sub={`per månad · ${inc.length} poster`} />
          <Kpi label="Prishöjningar senaste året" value={String(raised.length)} sub={raised.length ? `${kr(raised.reduce((s, r) => s + (r.priceChange!.to - r.priceChange!.from) * (r.yearly / Math.max(1, r.avg)), 0))} mer per år` : 'Inga höjningar'} warn={raised.length > 0} />
        </div>

        <div className="grid grid-cols-3 gap-4">
          <Card className="col-span-2 overflow-hidden" aria-label="Återkommande poster">
            <div className="flex items-center gap-3 px-[18px] pb-2.5 pt-3.5">
              <h2 className="m-0 flex-1 text-[13px] font-semibold">{view === 'expense' ? 'Betalningar' : view === 'income' ? 'Inkomster' : 'Avslutade'}</h2>
              <Segmented
                label="Visa"
                value={view}
                onChange={setView}
                options={[
                  { value: 'expense', label: `Betalningar ${exp.length}` },
                  { value: 'income', label: `Inkomster ${inc.length}` },
                  { value: 'ended', label: `Avslutade ${ended.length}` }
                ]}
              />
            </div>
            {rows.length === 0 ? (
              <div className="px-[18px] pb-4 text-text2">Inget här.</div>
            ) : (
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <th className="th pl-[18px]">Namn</th>
                    <th className="th">Rytm</th>
                    <th className="th text-right">Belopp</th>
                    <th className="th text-right">Per år</th>
                    <th className="th">{view === 'ended' ? 'Senast' : 'Nästa'}</th>
                    <th className="th pr-[18px]" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={`${r.kind}${r.key}${r.accountId}`} className="group hover:bg-surface2">
                      <td className="td pl-[18px]">
                        <div className="flex items-center gap-2">
                          <span aria-hidden="true" className="h-2 w-2 flex-none rounded-sm" style={{ background: c.hex(r.categoryId) }} />
                          <Link to={`/transaktioner?q=${encodeURIComponent(r.name)}`} className="font-medium text-text no-underline hover:underline" title="Visa transaktionerna">
                            {r.name}
                          </Link>
                          {r.priceChange && r.priceChange.to > r.priceChange.from && (
                            <span className="rounded bg-warn-soft px-1.5 text-[11px] font-medium text-warn" title={`Höjt ${r.priceChange.date}`}>
                              höjt från {kr(r.priceChange.from)}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-text3">{c.name(r.categoryId)} · {r.count} gånger sedan {r.first.slice(0, 7)}</div>
                      </td>
                      <td className="td text-text2">{CAD[r.cadence]}</td>
                      <td className="td num text-right font-medium">
                        {r.variable ? '≈ ' : ''}
                        {kr(r.variable ? r.avg : r.amount)}
                      </td>
                      <td className="td num text-right text-text2">{kr(r.yearly)}</td>
                      <td className="td num text-text2">{view === 'ended' ? r.last : <NextDate iso={r.next} today={today} />}</td>
                      <td className="td pr-[18px] text-right">
                        <button type="button" onClick={() => ignore(r)} className="cursor-pointer border-0 bg-transparent p-0 text-label text-text3 opacity-0 hover:text-text group-hover:opacity-100 focus:opacity-100">
                          Inte återkommande
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {ignored.length > 0 && (
              <div className="flex items-center gap-2 border-t border-line px-[18px] py-2.5 text-label text-text2">
                {ignored.length} {ignored.length === 1 ? 'handlare är dold' : 'handlare är dolda'}.
                <Button variant="ghost" className="h-6 px-1.5 text-label" onClick={() => update((x) => (x.recurringIgnore = []), 'Visa dolda återkommande')}>
                  Visa igen
                </Button>
              </div>
            )}
          </Card>

          <Card className="px-[18px] py-4" aria-label="Kommande 30 dagar">
            <CardTitle right={<Link to="/prognos" className="text-label">Prognos</Link>}>Kommande 30 dagar</CardTitle>
            <div className="mt-2.5 flex flex-col">
              {next30.length === 0 && <div className="text-text2">Inget väntat.</div>}
              {next30.slice(0, 16).map((x, i) => (
                <div key={i} className="flex h-9 items-center gap-2.5 border-b border-line text-[12.5px] last:border-b-0">
                  <span className="num w-[64px] flex-none whitespace-nowrap text-text2">{shortDay(x.date)}</span>
                  <span className="min-w-0 flex-1 truncate">{x.r.name}</span>
                  <span className="num font-medium" style={{ color: x.r.kind === 'income' ? 'var(--pos)' : undefined }}>
                    {x.r.variable ? '≈ ' : ''}
                    {kr(x.r.kind === 'income' ? x.r.avg : -x.r.avg, { sign: true })}
                  </span>
                </div>
              ))}
            </div>
            <p className="mb-0 mt-3 text-label text-text3">Beräknat ur tidigare dragningar. ≈ betyder att beloppet varierar.</p>
          </Card>
        </div>
      </main>
    </>
  )
}

function Kpi({ label, value, sub, warn }: { label: string; value: string; sub: string; warn?: boolean }) {
  return (
    <Card className="px-[18px] py-4">
      <div className="text-label text-text2">{label}</div>
      <div className="num mt-1 text-kpi font-semibold tracking-[-.01em]" style={{ color: warn ? 'var(--warn)' : undefined }}>
        {value}
      </div>
      <div className="num mt-0.5 text-label text-text2">{sub}</div>
    </Card>
  )
}


function NextDate({ iso, today }: { iso: string; today: string }) {
  const n = daysBetween(today, iso)
  return (
    <span title={iso}>
      {n <= 0 ? 'i dag' : n === 1 ? 'i morgon' : n <= 14 ? `om ${n} dagar` : cap(shortDay(iso))}
    </span>
  )
}
