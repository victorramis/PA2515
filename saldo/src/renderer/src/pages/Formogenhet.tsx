import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Topbar } from '@/components/layout/Topbar'
import { TipBox, axisProps, gridProps } from '@/components/charts/ChartTooltip'
import { Card, CardTitle, Segmented } from '@/components/ui/primitives'
import { accountBalance } from '@/lib/analytics'
import { cap, isoDate, monthLabel } from '@/lib/format'
import { useMoney } from '@/lib/hooks'
import { netWorthSeries } from '@/lib/networth'
import { hasHolding, isHoldingAsset } from '@/lib/pension-map'
import { useData } from '@/store'

type Range = '12' | '24'

/** Nettoförmögenhet: tillgångar minus skulder, nu och över tid. */
export function Formogenhet() {
  const d = useData()
  const { kr, axis } = useMoney()
  const today = isoDate(new Date())
  const [withPension, setWithPension] = useState(false)
  const [range, setRange] = useState<Range>('24')
  const series = useMemo(() => netWorthSeries(d, today, Number(range), { pension: withPension }), [d, today, range, withPension])
  const now = series[series.length - 1]
  const yearAgo = series.length > 12 ? series[series.length - 13] : series[0]
  const monthAgo = series[series.length - 2] ?? now
  const holding = hasHolding(d)
  const loans = d.loans ?? []

  const groups: { label: string; items: { name: string; sub: string; value: number; to?: string }[] }[] = [
    {
      label: 'Konton',
      items: d.accounts.map((a) => ({ name: a.name, sub: a.kind === 'manual' ? 'Manuellt' : a.kind === 'card' ? 'Kort' : 'Bank', value: accountBalance(a, d.transactions), to: '/konton' }))
    },
    {
      label: 'Sparande och företag',
      items: d.privateAssets.filter((a) => holding || !isHoldingAsset(a.id)).map((a) => ({ name: a.name, sub: a.sub, value: a.value, to: '/pension' }))
    },
    ...(d.property ? [{ label: 'Bostad', items: [{ name: d.property.name, sub: `Uppskattat värde ${d.property.updatedAt}`, value: d.property.value, to: '/lan' }] }] : []),
    ...(withPension ? [{ label: 'Pension', items: [{ name: 'Pensioner enligt minPension', sub: 'Kan inte tas ut före pensionen', value: now.pension, to: '/pension' }] }] : []),
    ...(loans.length ? [{ label: 'Skulder', items: loans.map((l) => ({ name: l.name, sub: `${l.lender} · ${String(l.rate).replace('.', ',')} %`, value: -l.balance, to: '/lan' })) }] : [])
  ]

  const parts: { key: 'cash' | 'investments' | 'property' | 'pension'; label: string; color: string }[] = [
    { key: 'cash', label: 'Konton', color: '#3E95CF' },
    { key: 'investments', label: 'Sparande och företag', color: '#8A5CC2' },
    { key: 'property', label: 'Bostad', color: '#B5932A' },
    ...(withPension ? [{ key: 'pension' as const, label: 'Pension', color: '#3F9B5F' }] : [])
  ]

  return (
    <>
      <Topbar title="Nettoförmögenhet" />
      <main className="flex flex-1 flex-col gap-4 overflow-auto px-7 pb-7 pt-5 [&>*]:shrink-0">
        <div className="flex items-center gap-3 text-[12.5px] text-text2">
          <Segmented
            label="Pension"
            value={withPension ? 'med' : 'utan'}
            onChange={(v) => setWithPension(v === 'med')}
            options={[
              { value: 'utan', label: 'Utan pension' },
              { value: 'med', label: 'Med pension' }
            ]}
          />
          <span>{withPension ? 'Pensionerna räknas med, fast de inte kan tas ut förrän du går i pension.' : 'Det du kan använda före pensionen. Pensionerna räknas inte med.'}</span>
          <div className="flex-1" />
          <Segmented label="Period" value={range} onChange={setRange} options={[{ value: '12', label: '12 mån' }, { value: '24', label: '24 mån' }]} />
        </div>

        <div className="grid grid-cols-4 gap-4">
          <Card className="px-[18px] py-4">
            <div className="text-label text-text2">Nettoförmögenhet</div>
            <div className="num mt-1 text-kpi font-semibold tracking-[-.01em]">{kr(now.net)}</div>
            <div className="num mt-0.5 text-label" style={{ color: now.net - monthAgo.net >= 0 ? 'var(--pos)' : 'var(--neg)' }}>
              {kr(now.net - monthAgo.net, { sign: true })} sedan förra månaden
            </div>
          </Card>
          <Card className="px-[18px] py-4">
            <div className="text-label text-text2">Förändring på ett år</div>
            <div className="num mt-1 text-kpi font-semibold tracking-[-.01em]" style={{ color: now.net - yearAgo.net >= 0 ? 'var(--pos)' : 'var(--neg)' }}>
              {kr(now.net - yearAgo.net, { sign: true })}
            </div>
            <div className="num mt-0.5 text-label text-text2">sedan {monthLabel(yearAgo.key)}</div>
          </Card>
          <Card className="px-[18px] py-4">
            <div className="text-label text-text2">Tillgångar</div>
            <div className="num mt-1 text-kpi font-semibold tracking-[-.01em]">{kr(now.assets)}</div>
            <div className="num mt-0.5 text-label text-text2">konton, sparande{d.property ? ', bostad' : ''}{withPension ? ', pension' : ''}</div>
          </Card>
          <Link to="/lan" className="card block px-[18px] py-4 text-text no-underline hover:border-accent">
            <div className="text-label text-text2">Skulder</div>
            <div className="num mt-1 text-kpi font-semibold tracking-[-.01em]">{kr(-now.debt)}</div>
            <div className="mt-0.5 text-label text-accent">{loans.length ? `${loans.length} lån · visa lån →` : 'Lägg till lån →'}</div>
          </Link>
        </div>

        <Card className="px-[18px] pb-3 pt-4" aria-label="Nettoförmögenhet över tid">
          <CardTitle
            right={
              <div className="flex gap-4 text-label text-text2">
                {parts.map((p) => (
                  <span key={p.key} className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm" style={{ background: p.color }} />
                    {p.label}
                  </span>
                ))}
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-neg" />Skulder</span>
              </div>
            }
          >
            Över tid
          </CardTitle>
          <div className="mt-3.5 h-[260px]">
            <ResponsiveContainer>
              <AreaChart data={series.map((p) => ({ ...p, negDebt: -p.debt, label: monthLabel(p.key, 'short') }))} stackOffset="sign" margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="label" {...axisProps} />
                <YAxis {...axisProps} width={52} tickFormatter={axis} />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null
                    const p = payload[0].payload as (typeof series)[number]
                    return (
                      <TipBox
                        title={cap(monthLabel(p.key))}
                        rows={[...parts.map((x) => ({ label: x.label, value: kr(p[x.key]), color: x.color })), { label: 'Skulder', value: kr(-p.debt), color: 'var(--neg)' }]}
                        foot={{ label: 'Netto', value: kr(p.net) }}
                      />
                    )
                  }}
                />
                {parts.map((p) => (
                  <Area key={p.key} dataKey={p.key} stackId="a" stroke={p.color} fill={p.color} fillOpacity={0.55} isAnimationActive={false} />
                ))}
                <Area dataKey="negDebt" stackId="a" stroke="var(--neg)" fill="var(--neg)" fillOpacity={0.35} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <p className="mb-0 mt-2 text-label text-text3">
            Kontona räknas ur transaktionerna. Sparande, bostad och lån följer värdena du har sparat (före det första används det första kända). Pensionerna följer avläsningarna från minPension.
          </p>
        </Card>

        <Card className="overflow-hidden" aria-label="Tillgångar och skulder">
          <CardTitle className="px-[18px] pb-2 pt-3.5">Tillgångar och skulder i dag</CardTitle>
          <table className="w-full border-collapse">
            <tbody>
              {groups.map((g) => (
                <GroupRows key={g.label} label={g.label} items={g.items} />
              ))}
              <tr>
                <td className="td pl-[18px] font-semibold">Nettoförmögenhet</td>
                <td className="td" />
                <td className="td num pr-[18px] text-right font-semibold">{kr(now.net)}</td>
              </tr>
            </tbody>
          </table>
        </Card>
      </main>
    </>
  )

  function GroupRows({ label, items }: { label: string; items: { name: string; sub: string; value: number; to?: string }[] }) {
    const sum = items.reduce((s, x) => s + x.value, 0)
    return (
      <>
        <tr className="bg-surface2">
          <td className="td pl-[18px] text-label font-semibold text-text2" colSpan={2}>
            {label}
          </td>
          <td className="td num pr-[18px] text-right text-label font-semibold text-text2">{kr(sum)}</td>
        </tr>
        {items.map((x, i) => (
          <tr key={i}>
            <td className="td pl-[18px]">{x.to ? <Link to={x.to} className="text-text no-underline hover:underline">{x.name}</Link> : x.name}</td>
            <td className="td text-text3">{x.sub}</td>
            <td className="td num pr-[18px] text-right" style={{ color: x.value < 0 ? 'var(--neg)' : undefined }}>
              {kr(x.value)}
            </td>
          </tr>
        ))}
      </>
    )
  }
}
