import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Topbar } from '@/components/layout/Topbar'
import { TipBox, axisProps, gridProps } from '@/components/charts/ChartTooltip'
import { Card, CardTitle, EmptyState } from '@/components/ui/primitives'
import { untilPayday } from '@/lib/forecast'
import { cap, monthLabel, shortDay } from '@/lib/format'
import { useMoney } from '@/lib/hooks'
import { useInsights } from '@/lib/insights'
import { useData } from '@/store'

/** Prognos för månaden och kassaflödet fram till nästa lön. */
export function Prognos() {
  const d = useData()
  const { kr, axis } = useMoney()
  const { rec, fc, today } = useInsights()
  const pay = useMemo(() => (fc ? untilPayday(d, rec, fc.variablePerDay, today) : null), [d, rec, fc, today])

  if (!fc || !pay) {
    return (
      <>
        <Topbar title="Prognos" />
        <main className="flex flex-1 flex-col gap-4 overflow-auto px-7 pb-7 pt-5">
          <EmptyState icon="trend" title="Ingen prognos än">
            Prognosen bygger på dina transaktioner. Koppla banken eller importera några månader först.
          </EmptyState>
        </main>
      </>
    )
  }
  const month = monthLabel(fc.key, 'name')
  const vsAvg = fc.avgExp ? ((fc.projectedExp - fc.avgExp) / fc.avgExp) * 100 : 0
  const acct = d.accounts.find((a) => a.id === pay.accountId)

  return (
    <>
      <Topbar title="Prognos" />
      <main className="flex flex-1 flex-col gap-4 overflow-auto px-7 pb-7 pt-5 [&>*]:shrink-0">
        <div className="grid grid-cols-4 gap-4">
          <Card className="px-[18px] py-4">
            <div className="text-label text-text2">Beräknade utgifter i {month}</div>
            <div className="num mt-1 text-kpi font-semibold tracking-[-.01em]">{kr(fc.projectedExp)}</div>
            <div className="num mt-0.5 text-label" style={{ color: vsAvg > 5 ? 'var(--neg)' : vsAvg < -5 ? 'var(--pos)' : 'var(--text2)' }}>
              {vsAvg >= 0 ? '+' : '−'}
              {Math.abs(Math.round(vsAvg))} % mot snittet {kr(fc.avgExp)}
            </div>
          </Card>
          <Card className="px-[18px] py-4">
            <div className="text-label text-text2">Beräknade inkomster</div>
            <div className="num mt-1 text-kpi font-semibold tracking-[-.01em]">{kr(fc.projectedInc)}</div>
            <div className="num mt-0.5 text-label text-text2">
              {kr(fc.earned)} hittills{fc.dueIncSum ? ` + ${kr(fc.dueIncSum)} väntat` : ''}
            </div>
          </Card>
          <Card className="px-[18px] py-4">
            <div className="text-label text-text2">Beräknat netto för månaden</div>
            <div className="num mt-1 text-kpi font-semibold tracking-[-.01em]" style={{ color: fc.projectedNet >= 0 ? 'var(--pos)' : 'var(--neg)' }}>
              {kr(fc.projectedNet, { sign: true })}
            </div>
            <div className="num mt-0.5 text-label text-text2">{fc.daysLeft} dagar kvar av {month}</div>
          </Card>
          <Card className="px-[18px] py-4">
            <div className="text-label text-text2">Kvar till lönen{pay.payday ? ` ${Number(pay.payday.date.slice(8))}/${Number(pay.payday.date.slice(5, 7))}` : ''}</div>
            <div className="num mt-1 text-kpi font-semibold tracking-[-.01em]" style={{ color: pay.payday && pay.left < 0 ? 'var(--neg)' : undefined }}>
              {pay.payday ? kr(pay.left) : '–'}
            </div>
            <div className="num mt-0.5 text-label text-text2">{pay.payday ? `${acct?.name ?? 'Lönekontot'}, om ${pay.days} ${pay.days === 1 ? 'dag' : 'dagar'}` : 'Ingen månadslön hittad'}</div>
          </Card>
        </div>

        <div className="grid grid-cols-3 gap-4">
          <Card className="col-span-2 px-[18px] pb-3 pt-4" aria-label="Utgifter under månaden">
            <CardTitle
              right={
                <div className="flex gap-4 text-label text-text2">
                  <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-accent" />Hittills</span>
                  <span className="flex items-center gap-1.5"><span className="h-0.5 w-3.5 border-t-2 border-dashed border-accent" />Prognos</span>
                  <span className="flex items-center gap-1.5"><span className="h-0.5 w-3.5 bg-text3" />Snitt</span>
                </div>
              }
            >
              Utgifter i {month}, dag för dag
            </CardTitle>
            <div className="mt-3.5 h-[240px]">
              <ResponsiveContainer>
                <ComposedChart data={fc.daily} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="day" {...axisProps} interval={4} />
                  <YAxis {...axisProps} width={44} tickFormatter={axis} />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null
                      const p = payload[0].payload as (typeof fc.daily)[number]
                      return (
                        <TipBox
                          title={`${p.day} ${month}`}
                          rows={[
                            ...(p.actual !== undefined ? [{ label: 'Utgifter hittills', value: kr(p.actual) }] : [{ label: 'Prognos', value: kr(p.projected ?? 0) }]),
                            { label: 'Snittmånad', value: kr(p.avg) }
                          ]}
                        />
                      )
                    }}
                  />
                  <Area dataKey="actual" stroke="var(--accent)" fill="var(--accent)" fillOpacity={0.14} strokeWidth={2} isAnimationActive={false} />
                  <Line dataKey="projected" stroke="var(--accent)" strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
                  <Line dataKey="avg" stroke="var(--text3)" strokeWidth={1.4} dot={false} isAnimationActive={false} />
                  <ReferenceLine x={Number(today.slice(8))} stroke="var(--line)" />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </Card>
          <Card className="px-[18px] py-4" aria-label="Så räknas prognosen">
            <CardTitle>Så räknas utgifterna</CardTitle>
            <dl className="num mt-3 grid grid-cols-[1fr_auto] gap-x-3 gap-y-2 text-[12.5px]">
              <dt className="text-text2">Dragna hittills</dt>
              <dd className="m-0 text-right">{kr(fc.spent)}</dd>
              <dt className="text-text2">Kända dragningar som återstår ({fc.dueExp.length})</dt>
              <dd className="m-0 text-right">{kr(fc.dueExpSum)}</dd>
              <dt className="text-text2">Rörliga utgifter, {fc.daysLeft} dagar à {kr(fc.variablePerDay)}</dt>
              <dd className="m-0 text-right">{kr(fc.variableLeft)}</dd>
              <dt className="border-t border-line pt-2 font-semibold">Beräknat för {month}</dt>
              <dd className="m-0 border-t border-line pt-2 text-right font-semibold">{kr(fc.projectedExp)}</dd>
            </dl>
            <p className="mb-0 mt-3 text-label text-text3">
              Rörliga utgifter är allt som inte är återkommande, som snitt per dag för de tre senaste hela månaderna. Överföringar mellan egna konton räknas inte.
            </p>
          </Card>
        </div>

        <div className="grid grid-cols-3 gap-4">
          <Card className="col-span-2 overflow-hidden" aria-label="Kvar av månaden">
            <CardTitle className="px-[18px] pb-2.5 pt-3.5" right={<Link to="/aterkommande" className="text-label">Alla återkommande</Link>}>
              Väntas resten av {month}
            </CardTitle>
            {[...fc.dueInc, ...fc.dueExp].length === 0 ? (
              <div className="px-[18px] pb-4 text-text2">Inga fler kända dragningar eller inkomster i {month}.</div>
            ) : (
              <table className="w-full border-collapse">
                <tbody>
                  {[...fc.dueInc, ...fc.dueExp]
                    .sort((a, b) => (a.date < b.date ? -1 : 1))
                    .map((x, i) => (
                      <tr key={i}>
                        <td className="td num w-[90px] pl-[18px] text-text2">{shortDay(x.date)}</td>
                        <td className="td font-medium">{x.r.name}</td>
                        <td className="td text-text2">{d.accounts.find((a) => a.id === x.r.accountId)?.name ?? ''}</td>
                        <td className="td num pr-[18px] text-right font-medium" style={{ color: x.r.kind === 'income' ? 'var(--pos)' : undefined }}>
                          {x.r.variable ? '≈ ' : ''}
                          {kr(x.r.kind === 'income' ? x.r.avg : -x.r.avg, { sign: true })}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            )}
          </Card>
          <Card className="px-[18px] py-4" aria-label="Fram till lönen">
            <CardTitle>Fram till lönen</CardTitle>
            {pay.payday ? (
              <>
                <dl className="num mt-3 grid grid-cols-[1fr_auto] gap-x-3 gap-y-2 text-[12.5px]">
                  <dt className="text-text2">Saldo på {acct?.name ?? 'lönekontot'}</dt>
                  <dd className="m-0 text-right">{kr(pay.balance)}</dd>
                  <dt className="text-text2">Kända dragningar från kontot</dt>
                  <dd className="m-0 text-right">{kr(-pay.dueFromAccount)}</dd>
                  <dt className="text-text2">Rörliga utgifter, uppskattat</dt>
                  <dd className="m-0 text-right">{kr(-pay.variable)}</dd>
                  <dt className="border-t border-line pt-2 font-semibold">Kvar dagen före lönen</dt>
                  <dd className="m-0 border-t border-line pt-2 text-right font-semibold" style={{ color: pay.left < 0 ? 'var(--neg)' : undefined }}>
                    {kr(pay.left)}
                  </dd>
                </dl>
                <p className="mb-0 mt-3 text-label text-text3">
                  {cap(pay.payday.r.name)} väntas {pay.payday.date} ({kr(pay.payday.r.avg)}). Rörliga utgifter kan gå på kort och dras först med kortfakturan, så beloppet är en försiktig uppskattning.
                </p>
              </>
            ) : (
              <p className="mt-3 text-text2">Saldo har inte hittat någon månadslön. Den visas här när minst tre löner har kommit in.</p>
            )}
          </Card>
        </div>
      </main>
    </>
  )
}
