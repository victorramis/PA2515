import { useMemo, useState } from 'react'
import { CartesianGrid, Line, LineChart, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { TipBox, axisProps, gridProps } from '@/components/charts/ChartTooltip'
import { Segmented } from '@/components/ui/primitives'
import { cap, monthKey, monthLabel, shiftMonth } from '@/lib/format'
import { useCats, useMoney } from '@/lib/hooks'
import type { Transaction } from '@/lib/types'
import { useData } from '@/store'

export type TrendPoint = { key: string; sum: number; v?: number; p?: number }

/**
 * Innevarande månad är inte klar. Den läggs i `p` (ritas streckad) i stället för `v`, och föregående
 * punkt får båda så att linjerna möts. Övriga månader har `v` = `sum`.
 */
export function markOngoing<T extends { key: string; sum: number }>(pts: T[], today = new Date()): (T & TrendPoint)[] {
  const out = pts.map((p) => ({ ...p, v: p.sum as number | undefined, p: undefined as number | undefined }))
  const last = out[out.length - 1]
  if (out.length > 1 && last.key === monthKey(isoDay(today))) {
    last.p = last.sum
    last.v = undefined
    out[out.length - 2].p = out[out.length - 2].sum
  }
  return out
}

/** Snitt över hela månader (pågående månad räknas inte), totalt över alla. */
export function trendStats(pts: TrendPoint[]) {
  const done = pts.filter((p) => p.v !== undefined)
  return {
    avg: done.reduce((a, p) => a + p.sum, 0) / Math.max(1, done.length),
    total: pts.reduce((a, p) => a + p.sum, 0),
    ongoing: pts.length > 0 && pts[pts.length - 1].v === undefined
  }
}

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/**
 * Summa per månad för en kategori (med underkategorier) över tid. Utgifter visas som positiva belopp,
 * inkomstkategorier som inkomst. Klick på en punkt väljer den månaden.
 */
export function CategoryTrend({ catId, accountId, month, onPickMonth, txs }: { catId: string; accountId?: string; month: string | null; onPickMonth: (m: string) => void; txs?: Transaction[] }) {
  const d = useData()
  // Standard: dina transaktioner. Den gemensamma delen skickar in sina kostnader.
  const list = txs ?? d.transactions
  const c = useCats()
  const { kr, axis } = useMoney()
  const [span, setSpan] = useState<'12' | '24' | '0'>('24')
  const [open, setOpen] = useState(true)
  const main = c.main(catId)
  const income = main?.type === 'inkomst'
  const ids = useMemo(() => new Set([catId, ...c.cats.filter((x) => x.parentId === catId).map((x) => x.id)]), [catId, c.cats])

  const series = useMemo(() => {
    const per = new Map<string, number>()
    for (const t of list) {
      if (!t.categoryId || !ids.has(t.categoryId) || (accountId && t.accountId !== accountId)) continue
      const m = monthKey(t.date)
      per.set(m, (per.get(m) ?? 0) + (income ? t.amount : -t.amount))
    }
    // Alla månader från första transaktionen (i någon kategori) till den senaste, utan hål.
    const all = list.map((t) => monthKey(t.date)).sort()
    if (!all.length) return []
    const keys: string[] = []
    for (let m = all[0]; m <= all[all.length - 1]; m = shiftMonth(m, 1)) keys.push(m)
    const n = Number(span)
    return markOngoing((n ? keys.slice(-n) : keys).map((k) => ({ key: k, sum: Math.round(per.get(k) ?? 0) })))
  }, [list, ids, accountId, income, span])

  if (series.length < 2) return null
  const total = series.reduce((a, p) => a + p.sum, 0)
  const { avg, ongoing } = trendStats(series)
  const cur = month ? series.find((p) => p.key === month) : undefined
  const col = c.hex(catId)
  const name = c.name(catId)

  return (
    <section className="card mb-3 flex-none px-4 py-2.5" aria-label={`${name} över tid`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
        <button type="button" className="cursor-pointer whitespace-nowrap border-0 bg-transparent p-0 text-[12.5px] font-semibold text-text" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? '▾' : '▸'} {name} över tid
        </button>
        <span className="num text-text2">
          {income ? 'inkomst' : 'spenderat'} snitt {kr(avg)} per månad{ongoing ? ' (hela månader)' : ''} · totalt {kr(total)}
        </span>
        <span className="flex-1" />
        {open && (
          <div className="whitespace-nowrap">
          <Segmented
            label="Tidsperiod"
            value={span}
            onChange={setSpan}
            options={[
              { value: '12', label: '12 mån' },
              { value: '24', label: '24 mån' },
              { value: '0', label: 'Allt' }
            ]}
          />
          </div>
        )}
      </div>
      {open && (
        <div className="mt-1.5 h-[130px]">
          <ResponsiveContainer>
            <LineChart
              data={series}
              margin={{ top: 8, right: 12, bottom: 0, left: 4 }}
              onClick={(e) => {
                const k = (e?.activePayload?.[0]?.payload as { key: string } | undefined)?.key
                if (k) onPickMonth(k)
              }}
              style={{ cursor: 'pointer' }}
            >
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="key" {...axisProps} tickFormatter={(k: string) => (k.endsWith('-01') ? k.slice(0, 4) : monthLabel(k, 'short'))} interval={series.length > 14 ? Math.ceil(series.length / 12) - 1 : 0} />
              <YAxis {...axisProps} width={44} tickFormatter={axis} />
              <Tooltip
                cursor={{ stroke: 'var(--line)' }}
                content={({ active, payload }) => {
                  const pt = payload?.[0]?.payload as { key: string; v?: number; sum: number } | undefined
                  return active && pt ? (
                    <TipBox
                      title={cap(monthLabel(pt.key)) + (pt.v === undefined ? ' (pågår)' : '')}
                      rows={[{ label: name, value: kr(pt.sum), color: col }]}
                      foot={{ label: 'Klicka', value: 'visa månaden' }}
                    />
                  ) : null
                }}
              />
              <ReferenceLine y={avg} stroke="var(--text3)" strokeDasharray="4 4" />
              <Line dataKey="v" stroke={col} strokeWidth={2} dot={{ r: 2.5, fill: col, strokeWidth: 0 }} activeDot={{ r: 4 }} isAnimationActive={false} />
              {ongoing && <Line dataKey="p" stroke={col} strokeWidth={2} strokeDasharray="3 3" strokeOpacity={0.6} dot={{ r: 2.5, fill: 'var(--surface)', stroke: col, strokeWidth: 1.5 }} activeDot={{ r: 4 }} isAnimationActive={false} legendType="none" />}
              {cur && <ReferenceDot x={cur.key} y={cur.sum} r={5} fill={col} stroke="var(--surface)" strokeWidth={2} />}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  )
}
