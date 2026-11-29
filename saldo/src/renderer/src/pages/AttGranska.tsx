import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Topbar } from '@/components/layout/Topbar'
import { Button, SuccessMark } from '@/components/ui/primitives'
import { toastUndo } from '@/components/ui/toast'
import { catchUp, catchUpCandidates, countSimilar, propagate, setManual } from '@/lib/actions'
import { aiSuggest, merchantKey, needsReview, UNCERTAIN_BELOW } from '@/lib/categorize'
import { useCats, useMoney } from '@/lib/hooks'
import type { Transaction } from '@/lib/types'
import { useData, useStore } from '@/store'

const QUICK = ['liv', 'rest', 'drv', 'sl', 'str', 'evt', 'apo', 'trn', 'resor', 'hem', 'klader', 'bil', 'ovrigt']

type View = 'alla' | 'okat' | 'osakra'

export function AttGranska() {
  const d = useData()
  const update = useStore((s) => s.update)
  const { kr } = useMoney()
  const c = useCats()
  const [view, setView] = useState<View>('alla')
  const [curId, setCurId] = useState<string | null>(null)
  const [remember, setRemember] = useState(true)
  const [done, setDone] = useState(0)
  const mainRef = useRef<HTMLElement>(null)

  const all = useMemo(() => d.transactions.filter(needsReview).sort((a, b) => (a.date < b.date ? 1 : -1)), [d.transactions])
  const queue = all.filter((t) => (view === 'okat' ? !t.categoryId : view === 'osakra' ? t.source === 'ai' || (topPct(t) < UNCERTAIN_BELOW) : true))
  const cur = queue.find((t) => t.id === curId) ?? queue[0] ?? null
  const idx = cur ? queue.indexOf(cur) : -1
  const total = done + all.length

  useEffect(() => {
    mainRef.current?.focus()
  }, [cur?.id])

  const sugg = cur ? (cur.suggestions?.length ? cur.suggestions : aiSuggest(cur)) : []
  const [q, setQ] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  // Hur ofta varje kategori används (för att visa de vanligaste först), separat för utgifter och inkomster.
  const usage = useMemo(() => {
    const m = { out: new Map<string, number>(), in: new Map<string, number>() }
    for (const t of d.transactions) {
      if (!t.categoryId || t.source === 'ai') continue
      const mm = t.amount < 0 ? m.out : m.in
      mm.set(t.categoryId, (mm.get(t.categoryId) ?? 0) + 1)
    }
    return m
  }, [d.transactions])
  const income = !!cur && cur.amount > 0
  const fits = (id: string) => {
    const t = c.byId.get(id)?.type
    return income ? t !== 'utgift' : t !== 'inkomst'
  }
  const used = income ? usage.in : usage.out
  const leafIds = c.leaves.map((l) => l.id)
  const rest = [...leafIds.filter((id) => used.has(id)).sort((a, b) => used.get(b)! - used.get(a)!), ...QUICK, ...leafIds]
    .filter((id, i, arr) => arr.indexOf(id) === i && c.byId.has(id) && fits(id) && !sugg.some((s) => s.categoryId === id))
    .slice(0, 6)
  const options = [...sugg.map((s) => s.categoryId), ...rest]
  // Alla valbara kategorier grupperade under huvudkategori, passande typ först.
  const groups = useMemo(() => {
    const tops = c.cats.filter((k) => !k.parentId)
    return tops
      .map((top) => ({ top, items: c.leaves.filter((l) => l.id === top.id || l.parentId === top.id) }))
      .filter((g) => g.items.length)
  }, [c])
  const fold = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const shown = groups
    .map((g) => ({ ...g, items: q.trim() ? g.items.filter((l) => fold(l.name).includes(fold(q.trim())) || fold(g.top.name).includes(fold(q.trim()))) : g.items }))
    .filter((g) => g.items.length)
    .sort((a, b) => Number(fits(b.top.id)) - Number(fits(a.top.id)))

  const finish = (t: Transaction, catId: string) => {
    let extra = 0
    update((x) => {
      setManual(x, [t.id], catId)
      // Liknande okategoriserade och osäkra från samma handlare får samma kategori direkt.
      extra = propagate(x, t, catId, remember && x.settings.learn)
    }, 'granskning')
    // Nästa i kön som fortfarande behöver granskas (de liknande har just försvunnit ur kön).
    const left = useStore.getState().data!.transactions.filter(needsReview)
    const after = queue.slice(idx + 1).find((q) => left.some((l) => l.id === q.id)) ?? queue.slice(0, idx).reverse().find((q) => left.some((l) => l.id === q.id))
    setDone((n) => n + 1 + extra)
    setCurId(after?.id ?? null)
    toastUndo(`”${t.description}” → ${c.name(catId)}${extra ? ` · ${extra} liknande fick också den` : ''}${remember && d.settings.learn ? ' · sparad för handlaren' : ''}`)
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (!cur) return
    const k = e.key
    if (e.metaKey || e.ctrlKey || e.altKey) return
    if ((e.target as HTMLElement).tagName === 'INPUT' && (e.target as HTMLInputElement).type === 'search') return
    if (k === '/') {
      e.preventDefault()
      searchRef.current?.focus()
      return
    }
    if (/^[1-9]$/.test(k)) {
      const id = options[Number(k) - 1]
      if (id) {
        e.preventDefault()
        finish(cur, id)
      }
    } else if (k === 'ArrowDown' || k === 's' || k === 'S') {
      const n = queue[idx + 1]
      if (n) {
        e.preventDefault()
        setCurId(n.id)
      }
    } else if (k === 'ArrowUp') {
      const n = queue[idx - 1]
      if (n) {
        e.preventDefault()
        setCurId(n.id)
      }
    } else if (k === 'ö' || k === 'Ö') {
      e.preventDefault()
      finish(cur, 'egna')
    }
  }

  const acctName = (id: string) => d.accounts.find((a) => a.id === id)?.name ?? ''
  const sim = cur ? countSimilar(d, cur) : { total: 0, open: 0 }
  const similarCount = sim.total
  const catchN = useMemo(() => catchUpCandidates(d).length, [d])

  return (
    <>
      <Topbar title="Att granska" />
      <div className="flex min-h-0 flex-1">
        <aside aria-label="Kö" className="flex w-[330px] flex-none flex-col border-r border-line bg-surface">
          <div className="flex items-center gap-2 px-4 pb-2.5 pt-3.5">
            <strong className="num flex-1 text-[13px] font-semibold">{all.length} kvar i kön</strong>
            <select className="f" aria-label="Visa" value={view} onChange={(e) => setView(e.target.value as View)}>
              <option value="alla">Alla</option>
              <option value="okat">Okategoriserade</option>
              <option value="osakra">Osäkra (under 70 %)</option>
            </select>
          </div>
          <div aria-hidden="true" className="mx-4 mb-2.5 h-1 rounded-sm bg-surface2">
            <div className="h-1 rounded-sm bg-accent transition-all" style={{ width: `${total ? (done / total) * 100 : 100}%` }} />
          </div>
          {catchN > 0 && (
            <div className="mx-4 mb-2.5">
              <Button
                variant="primary"
                className="h-7 w-full justify-center text-[12px]"
                title="Sätter kategori på okategoriserade från handlare du redan har kategoriserat"
                onClick={() => {
                  let n = 0
                  update((x) => void (n = catchUp(x)), 'kategorier från tidigare val')
                  setDone((v) => v + n)
                  setCurId(null)
                  toastUndo(`${n} ${n === 1 ? 'transaktion' : 'transaktioner'} fick kategori från dina tidigare val`)
                }}
              >
                Använd tidigare val på {catchN} {catchN === 1 ? 'transaktion' : 'transaktioner'}
              </Button>
            </div>
          )}
          <div className="flex flex-1 flex-col gap-0.5 overflow-auto px-2 pb-2">
            {queue.map((t) => {
              const p = topPct(t)
              const on = cur?.id === t.id
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setCurId(t.id)}
                  aria-current={on ? 'true' : undefined}
                  className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg border-0 px-3 py-[9px] text-left text-text"
                  style={{ background: on ? 'var(--accentSoft)' : 'transparent' }}
                >
                  <span className="min-w-0 flex-1 leading-[1.3]">
                    <span className="block truncate font-medium">{t.description}</span>
                    <span className="num block text-small text-text3">
                      {t.date} · {acctName(t.accountId).replace(/^American Express.*/, 'Amex').replace(/^Handelsbanken /, '')}
                    </span>
                  </span>
                  <span className="text-right leading-[1.3]">
                    <span className="num block font-medium">{kr(t.amount, { decimals: 2, sign: true })}</span>
                    <span className="block text-[11px]" style={{ color: p < UNCERTAIN_BELOW ? 'var(--warn)' : 'var(--text3)' }}>
                      {p < UNCERTAIN_BELOW ? 'Osäker' : 'Förslag'} · {p} %
                    </span>
                  </span>
                </button>
              )
            })}
            {!queue.length && <div className="px-3 py-6 text-center text-[12.5px] text-text2">Allt är granskat.</div>}
          </div>
        </aside>
        <main ref={mainRef} tabIndex={0} onKeyDown={onKey} aria-label="Granska transaktion, använd tangenterna 1 till 9" className="min-w-0 flex-1 overflow-auto px-10 py-7 outline-none">
          {cur ? (
            <div className="mx-auto flex max-w-[760px] flex-col gap-4">
              <div className="card px-6 py-[22px]">
                <div className="flex items-start gap-4">
                  <div className="flex-1">
                    <div className="num text-label text-text2">
                      {cur.date} · {acctName(cur.accountId)}
                    </div>
                    <div className="mt-1 text-[20px] font-semibold">{cur.description}</div>
                    <div className="mt-1 font-mono text-small text-text3">{cur.raw}</div>
                  </div>
                  <div className="num text-[24px] font-semibold">{kr(cur.amount, { decimals: 2, sign: true })}</div>
                </div>
                <div className="mt-3.5 border-t border-line pt-3 text-label text-text2">
                  {cur.context ?? (similarCount ? `${similarCount} tidigare transaktioner från samma handlare.` : 'Ingen tidigare transaktion från den här handlaren.')}
                  {cur.source === 'ai' && ` Nu satt som ”${c.name(cur.categoryId)}” med ${cur.aiConfidence} % säkerhet.`}
                </div>
              </div>
              {sim.open > 0 && (
                <div className="-mb-1 flex items-center gap-2 rounded-lg bg-accent-soft px-3 py-2 text-[12.5px]">
                  <span className="font-semibold text-accent">{sim.open} liknande</span>
                  <span className="text-text2">från {merchantKey(cur.description)} saknar också säker kategori och får samma val direkt.</span>
                </div>
              )}
              <section aria-label="Förslag">
                <h2 className="mb-2 mt-0 text-label font-semibold text-text2">Förslag</h2>
                <div className="grid grid-cols-3 gap-2.5">
                  {sugg.map((g, i) => (
                    <button
                      key={g.categoryId}
                      type="button"
                      onClick={() => finish(cur, g.categoryId)}
                      className="flex cursor-pointer flex-col gap-2 rounded-xl border px-3.5 py-3 text-left text-text"
                      style={{ background: i === 0 ? 'var(--accentSoft)' : 'var(--surface)', borderColor: i === 0 ? 'var(--accent)' : 'var(--line)' }}
                    >
                      <span className="flex items-center gap-2">
                        <kbd>{i + 1}</kbd>
                        <span className="h-2 w-2 rounded-sm" style={{ background: c.hex(g.categoryId) }} />
                        <span className="flex-1 font-semibold">{c.name(g.categoryId)}</span>
                        <span className="num text-label text-text2">{g.pct} %</span>
                      </span>
                      <span aria-hidden="true" className="h-1 rounded-sm bg-surface2">
                        <span className="block h-1 rounded-sm bg-accent" style={{ width: `${g.pct}%` }} />
                      </span>
                      <span className="min-h-[15px] text-small text-text3">{g.why || ' '}</span>
                    </button>
                  ))}
                </div>
              </section>
              <section aria-label="Vanliga kategorier">
                <h2 className="mb-2 mt-0 text-label font-semibold text-text2">{used.size ? 'Dina vanligaste' : 'Vanliga kategorier'}</h2>
                <div className="grid grid-cols-3 gap-2">
                  {rest.map((id, i) => (
                    <Button key={id} onClick={() => finish(cur, id)} className="h-9 justify-start gap-2.5">
                      <kbd>{sugg.length + i + 1}</kbd>
                      <span className="h-2 w-2 rounded-sm" style={{ background: c.hex(id) }} />
                      <span className="truncate">{c.name(id)}</span>
                    </Button>
                  ))}
                </div>
              </section>
              <section aria-label="Alla kategorier">
                <div className="mb-2 flex items-center gap-3">
                  <h2 className="m-0 flex-1 text-label font-semibold text-text2">Alla kategorier</h2>
                  <input
                    ref={searchRef}
                    type="search"
                    className="f h-7 w-[200px]"
                    placeholder="Sök kategori  /"
                    aria-label="Sök kategori"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    onKeyDown={(e) => {
                      const all = shown.flatMap((g) => g.items)
                      if (e.key === 'Enter' && all.length && q.trim()) {
                        e.preventDefault()
                        setQ('')
                        finish(cur, all[0].id)
                      } else if (e.key === 'Escape') {
                        setQ('')
                        mainRef.current?.focus()
                      }
                    }}
                  />
                </div>
                <div className="flex flex-col gap-2.5 rounded-xl border border-line bg-surface px-3.5 py-3">
                  {shown.map((g) => (
                    <div key={g.top.id} className="flex items-start gap-3" style={{ opacity: fits(g.top.id) ? 1 : 0.6 }}>
                      <span className="flex w-[130px] flex-none items-center gap-2 pt-[5px] text-label font-semibold text-text2">
                        <span className="h-2 w-2 flex-none rounded-sm" style={{ background: c.hex(g.top.id) }} />
                        <span className="truncate">{g.top.name}</span>
                      </span>
                      <div className="flex flex-1 flex-wrap gap-1.5">
                        {g.items.map((l) => (
                          <button
                            key={l.id}
                            type="button"
                            onClick={() => (setQ(''), finish(cur, l.id))}
                            className="h-7 cursor-pointer rounded-full border border-line bg-surface px-3 text-[12.5px] text-text hover:border-accent hover:bg-accent-soft"
                          >
                            {l.name}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                  {!shown.length && <div className="text-[12.5px] text-text2">Ingen kategori matchar ”{q}”. Skapa nya kategorier under Kategorier.</div>}
                </div>
              </section>
              <div className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2 text-[12.5px]">
                  <input type="checkbox" checked={remember} onChange={() => setRemember(!remember)} /> Kom ihåg för ”{merchantKey(cur.description)}” framöver
                </label>
                <span className="flex-1" />
                <Button onClick={() => queue[idx + 1] && setCurId(queue[idx + 1].id)}>
                  Hoppa över <kbd>S</kbd>
                </Button>
                <Button onClick={() => finish(cur, 'egna')}>
                  Överföring <kbd>Ö</kbd>
                </Button>
              </div>
              <div className="text-small text-text3">
                Tangenter: <kbd>1</kbd>–<kbd>9</kbd> väljer kategori · <kbd>/</kbd> söker kategori · <kbd>↑</kbd> <kbd>↓</kbd> byter transaktion · <kbd>⌘Z</kbd> ångrar
              </div>
            </div>
          ) : (
            <div className="mx-auto mt-[120px] max-w-[420px] text-center">
              <SuccessMark size={48} />
              <h2 className="mb-1.5 mt-3.5 text-title2 font-semibold">Kön är tom</h2>
              <p className="mb-4 mt-0 text-text2">Alla transaktioner har en kategori. Nya som appen är osäker på hamnar här.</p>
              <Link className="btn" to="/">
                Till översikten
              </Link>
            </div>
          )}
        </main>
      </div>
    </>
  )
}

function topPct(t: Transaction): number {
  if (t.source === 'ai' && t.aiConfidence != null) return t.aiConfidence
  return t.suggestions?.[0]?.pct ?? aiSuggest(t)[0].pct
}
