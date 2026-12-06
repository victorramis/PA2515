import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CategoryTrend, trendStats, markOngoing } from '@/components/charts/CategoryTrend'
import { Topbar } from '@/components/layout/Topbar'
import { Icon } from '@/components/ui/icon'
import { EmptyState, Switch } from '@/components/ui/primitives'
import { UNCAT } from '@/lib/analytics'
import { monthKey, monthLabel, shiftMonth } from '@/lib/format'
import { useCats, useMoney } from '@/lib/hooks'
import { analysisTx, entries, entryShare, genitive, splitLabel, whoName, type Entry, type Household } from '@/lib/household'
import { ICONS, PALETTE } from '@/lib/palette'
import type { Category } from '@/lib/types'
import { useData, useStore } from '@/store'
import { TreeItem } from './Kategorier'
import { CategorySelect } from './Transaktioner'

/**
 * Kategorierna i den gemensamma ekonomin: vad ni lägger per kategori, hur det ändras över tid och vilka
 * kategorier där dina transaktioner delas automatiskt. Kategorierna är desamma som i din privata del.
 */
export function GemensamtKategorier() {
  const d = useData()
  const h = d.household
  return (
    <>
      <Topbar title="Gemensamma kategorier" showPeriod={!!h} />
      {h ? (
        <Content h={h} />
      ) : (
        <main className="p-7">
          <EmptyState icon="tag" title="Den gemensamma ekonomin är inte startad" actions={<Link className="btn btn-primary h-8" to="/gemensamt">Kom igång</Link>}>
            När ni delar kostnader visas de här per kategori.
          </EmptyState>
        </main>
      )}
    </>
  )
}

function Content({ h }: { h: Household }) {
  const d = useData()
  const c = useCats()
  const period = useStore((s) => s.period)
  const setPeriod = useStore((s) => s.setPeriod)
  const { kr } = useMoney()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [picked, setPicked] = useState<string | null>(null)

  const all = useMemo(() => entries(d, c), [d, c])
  const txs = useMemo(() => analysisTx(h, all, 'all'), [h, all])
  const month = useMemo(() => all.filter((e) => monthKey(e.date) === period), [all, period])

  // Kostnad per kategori i månaden (okategoriserat under UNCAT).
  const sums = useMemo(() => {
    const m = new Map<string, number>()
    for (const e of month) m.set(e.categoryId ?? UNCAT, (m.get(e.categoryId ?? UNCAT) ?? 0) - e.amount)
    return m
  }, [month])
  const kids = (id: string) => c.cats.filter((k) => k.parentId === id)
  const sumFor = (id: string) => (sums.get(id) ?? 0) + kids(id).reduce((s, k) => s + (sums.get(k.id) ?? 0), 0)

  const s = q.trim().toLowerCase()
  const mains = c.cats.filter((k) => !k.parentId && k.type === 'utgift')
  const visible = (k: Category) => !s || k.name.toLowerCase().includes(s) || kids(k.id).some((x) => x.name.toLowerCase().includes(s))
  const top = [...mains].sort((a, b) => sumFor(b.id) - sumFor(a.id))[0]
  const selId = picked ?? top?.id ?? UNCAT
  const uncat = sums.get(UNCAT) ?? 0
  const hasUncat = all.some((e) => !e.categoryId)

  return (
    <main className="flex min-h-0 flex-1 gap-4 px-6 pb-6 pt-4">
      <section className="card flex w-[380px] flex-none flex-col overflow-hidden" aria-label="Kategoriträd">
        <div className="flex gap-2 p-3">
          <label className="flex flex-1">
            <span className="sr-only">Sök kategori</span>
            <input className="f w-full" type="search" placeholder="Sök kategori" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
        </div>
        <div className="flex px-[22px] pb-1.5 text-[11px] text-text3">
          <span className="flex-1">Namn</span>
          <span>
            {monthLabel(period, 'short')} {period.slice(0, 4)}
          </span>
        </div>
        <div role="tree" aria-label="Gemensamma kategorier" className="flex-1 overflow-auto px-2 pb-2">
          {mains.filter(visible).map((m) => {
            const ks = kids(m.id).filter((k) => !s || k.name.toLowerCase().includes(s) || m.name.toLowerCase().includes(s))
            const isOpen = !!open[m.id] || !!s
            return (
              <div key={m.id}>
                <TreeItem cat={m} level={0} sel={selId === m.id} caret={ks.length ? (isOpen ? '▾' : '▸') : ''} amt={kr(sumFor(m.id))} onPick={() => (setPicked(m.id), ks.length && setOpen({ ...open, [m.id]: !open[m.id] }))} />
                {isOpen && ks.map((k) => <TreeItem key={k.id} cat={k} level={1} sel={selId === k.id} caret="" amt={kr(sums.get(k.id) ?? 0)} onPick={() => setPicked(k.id)} />)}
              </div>
            )
          })}
          {hasUncat && !s && (
            <button
              type="button"
              role="treeitem"
              aria-selected={selId === UNCAT}
              onClick={() => setPicked(UNCAT)}
              className="mt-1 flex h-[30px] w-full cursor-pointer items-center gap-2 rounded-md border-0 pr-2.5 text-left text-[13px] font-semibold text-text"
              style={{ paddingLeft: 10, background: selId === UNCAT ? 'var(--accentSoft)' : 'transparent' }}
            >
              <span aria-hidden="true" className="w-2.5" />
              <span aria-hidden="true" className="inline-flex h-5 w-5 items-center justify-center rounded-[5px] text-[11px] text-white" style={{ background: c.hex(UNCAT) }}>
                ?
              </span>
              <span className="flex-1">Okategoriserad</span>
              <span className="num text-label font-normal text-text2">{kr(uncat)}</span>
            </button>
          )}
        </div>
      </section>
      <Detail key={selId} h={h} id={selId} all={all} month={month} txs={txs} period={period} onPickMonth={setPeriod} />
    </main>
  )
}

function Detail({ h, id, all, month, txs, period, onPickMonth }: { h: Household; id: string; all: Entry[]; month: Entry[]; txs: ReturnType<typeof analysisTx>; period: string; onPickMonth: (m: string) => void }) {
  const c = useCats()
  const update = useStore((s) => s.update)
  const privateLocked = useStore((s) => s.privateLocked)
  const { kr } = useMoney()
  const isUncat = id === UNCAT
  const cat = isUncat ? null : c.byId.get(id) ?? null
  const main = cat ? c.main(cat.id) : null
  const ids = useMemo(() => (isUncat ? new Set<string | null>([null]) : new Set<string | null>([id, ...c.cats.filter((k) => k.parentId === id).map((k) => k.id)])), [id, isUncat, c.cats])
  const rows = month.filter((e) => ids.has(e.categoryId))
  const total = rows.reduce((s, e) => s - e.amount, 0)
  const shares = rows.reduce((a, e) => {
    const x = entryShare(h, e)
    return { me: a.me + x.me, partner: a.partner + x.partner }
  }, { me: 0, partner: 0 })
  // Snitt per hel månad över de senaste 12.
  const avg = useMemo(() => {
    const first = all.reduce((m, e) => (e.date < m ? e.date : m), '9999').slice(0, 7)
    const keys = Array.from({ length: 12 }, (_, i) => shiftMonth(period, i - 11)).filter((k) => k >= first)
    const pts = markOngoing(keys.map((k) => ({ key: k, sum: all.filter((e) => monthKey(e.date) === k && ids.has(e.categoryId)).reduce((s, e) => s - e.amount, 0) })))
    return trendStats(pts).avg
  }, [all, ids, period])

  const auto = new Set(h.autoCats)
  const viaMain = !!cat?.parentId && auto.has(cat.parentId)
  const autoOn = !!cat && (auto.has(cat.id) || viaMain)
  const setAuto = (on: boolean) =>
    update((x) => {
      const g = x.household!
      const kidIds = c.cats.filter((k) => k.parentId === cat!.id).map((k) => k.id)
      const next = new Set(g.autoCats)
      if (on) {
        next.add(cat!.id)
        kidIds.forEach((k) => next.delete(k))
      } else {
        next.delete(cat!.id)
        kidIds.forEach((k) => next.delete(k))
      }
      g.autoCats = [...next]
    }, on ? `delar ${cat!.name} automatiskt` : `delar inte ${cat!.name} automatiskt`)

  const name = cat ? cat.name : 'Okategoriserad'
  return (
    <section className="card min-w-0 flex-1 overflow-auto px-6 py-5" aria-label="Kategoridetaljer">
      <div className="flex items-center gap-3.5">
        <span aria-hidden="true" className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] text-white" style={{ background: cat ? PALETTE[c.color(cat.id)] : c.hex(UNCAT) }}>
          {cat ? <Icon d={ICONS[cat.icon]} size={20} stroke={2} /> : '?'}
        </span>
        <div className="flex-1">
          <div className="text-label text-text2">{cat ? (cat.parentId ? `${main!.name} ›` : 'Huvudkategori') : 'Gemensamma kostnader utan kategori'}</div>
          <h2 className="m-0 text-[19px] font-semibold">{name}</h2>
        </div>
        {cat && !privateLocked && (
          <Link to="/kategorier" className="text-label text-accent no-underline" title="Kategorierna är desamma som i din privata del">
            Ändra namn, färg och ikon
          </Link>
        )}
      </div>

      <div className="mt-5 grid grid-cols-4 gap-4 border-t border-line pt-4" aria-label="Summering">
        {[
          [`${monthLabel(period, 'name').replace(/^./, (x) => x.toUpperCase())}`, kr(total), `${rows.length} ${rows.length === 1 ? 'post' : 'poster'}`],
          [`${genitive(h.myName)} del`, kr(shares.me), total ? `${Math.round((shares.me / total) * 100)} %` : ''],
          [`${genitive(h.partnerName)} del`, kr(shares.partner), total ? `${Math.round((shares.partner / total) * 100)} %` : ''],
          ['Snitt per månad', kr(avg), 'hela månader, högst 12']
        ].map(([l, v, sub]) => (
          <div key={l}>
            <div className="text-label text-text2">{l}</div>
            <div className="num text-[18px] font-semibold">{v}</div>
            <div className="text-small text-text3">{sub}</div>
          </div>
        ))}
      </div>

      {cat && (
        <div className="mt-4 flex items-center gap-4 rounded-lg border border-line px-4 py-3">
          <div className="flex-1">
            <div id="sw-auto">Dela dina transaktioner i {cat.name} automatiskt</div>
            <div className="text-label text-text3">
              {viaMain ? `Ingår eftersom hela ${main!.name} delas.` : `Från ${h.start}. Enskilda transaktioner kan du ändå dela eller ta bort för hand.`}
            </div>
          </div>
          {viaMain ? <Switch checked onChange={() => undefined} labelledBy="sw-auto" /> : <Switch checked={autoOn} onChange={setAuto} labelledBy="sw-auto" />}
        </div>
      )}

      {cat && (
        <div className="mt-4">
          <CategoryTrend catId={cat.id} month={period} onPickMonth={onPickMonth} txs={txs} />
        </div>
      )}

      <h3 className="mb-2 mt-4 text-[13px] font-semibold">
        {name} i {monthLabel(period, 'name')}
      </h3>
      {rows.length === 0 ? (
        <p className="m-0 text-text2">Inga gemensamma kostnader här i {monthLabel(period, 'name')}.</p>
      ) : (
        <table className="w-full table-fixed border-collapse" aria-label={`Gemensamma kostnader i ${name}`}>
          <colgroup>
            <col className="w-[92px]" />
            <col />
            <col className="w-[160px]" />
            <col className="w-[76px]" />
            <col className="w-[128px]" />
            <col className="w-[112px]" />
          </colgroup>
          <thead>
            <tr>
              <th className="th pl-0">Datum</th>
              <th className="th">Beskrivning</th>
              <th className="th">Kategori</th>
              <th className="th">Betalat av</th>
              <th className="th">Fördelning</th>
              <th className="th pr-0 text-right">Belopp</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.key}>
                <td className="td num pl-0 text-text2">{e.date}</td>
                <td className="td min-w-0">
                  <div className="truncate font-medium" title={e.description}>{e.description}</div>
                  <div className="truncate text-small text-text3">{e.txId ? 'Ditt konto' : e.importId ? 'Importerad' : 'Manuell'}</div>
                </td>
                <td className="td">
                  {e.itemId ? (
                    <CategorySelect
                      value={e.categoryId ?? ''}
                      placeholder="Ingen kategori"
                      onChange={(v) => update((x) => void (x.household!.items.find((i) => i.id === e.itemId)!.categoryId = v || null), 'ändrad kategori')}
                      className="h-7 w-full text-[12.5px]"
                    />
                  ) : (
                    <span className="block truncate text-text2" title="Din transaktion: kategorin ändras bland dina transaktioner">
                      {c.name(e.categoryId)}
                    </span>
                  )}
                </td>
                <td className="td truncate">{whoName(h, e.paidBy)}</td>
                <td className="td truncate text-text2">{splitLabel(h, e.split, e.date, true)}</td>
                <td className="td num pr-0 text-right font-medium" style={{ color: e.amount > 0 ? 'var(--pos)' : undefined }}>
                  {kr(e.amount, { decimals: 2, sign: true })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
