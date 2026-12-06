import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Topbar } from '@/components/layout/Topbar'
import { CatSwatch } from '@/components/ui/category-chip'
import { Dialog } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Bar, Button, Card, CardTitle, Field, Segmented } from '@/components/ui/primitives'
import { toastOk, toastUndo } from '@/components/ui/toast'
import { cap, formatPct, isoDate, monthKey, monthLabel, parseAmount, shiftMonth } from '@/lib/format'
import { useCats, useMoney } from '@/lib/hooks'
import { entries, entryShare, flowText, genitive, monthRatios, newHousehold, removeEntries, setEntrySplit, settle, splitLabel, whoName, type Entry, type Household, type Split, type Who } from '@/lib/household'
import { uid } from '@/lib/utils'
import { ExcelImportDialog, PickExcelButton, type PendingExcel } from '@/pages/GemensamtExcel'
import { CategorySelect } from '@/pages/Transaktioner'
import { useData, useStore } from '@/store'

const GRID = '100px minmax(160px,1fr) 156px 84px 168px 116px 108px 36px'

/** Den gemensamma ekonomin: månadens avräkning och alla gemensamma kostnader. */
export function Gemensamt() {
  const d = useData()
  const h = d.household
  return (
    <>
      <Topbar title="Gemensam ekonomi" showPeriod={!!h} />
      <main className="flex-1 overflow-auto px-7 pb-7 pt-5">{h ? <Avrakning h={h} /> : <Setup />}</main>
    </>
  )
}

function Avrakning({ h }: { h: Household }) {
  const d = useData()
  const update = useStore((s) => s.update)
  const period = useStore((s) => s.period)
  const setPeriod = useStore((s) => s.setPeriod)
  const { kr } = useMoney()
  const c = useCats()
  const [who, setWho] = useState<'' | Who>('')
  const [adding, setAdding] = useState(false)

  const all = useMemo(() => entries(d, c), [d, c])
  const byMonth = useMemo(() => {
    const m = new Map<string, Entry[]>()
    for (const e of all) {
      const k = monthKey(e.date)
      m.set(k, [...(m.get(k) ?? []), e])
    }
    return m
  }, [all])
  const list = byMonth.get(period) ?? []
  const s = settle(h, list)
  const shown = who ? list.filter((e) => e.paidBy === who) : list
  const me = h.myName
  const pa = h.partnerName
  const st = h.settled[period]
  const status = !st ? 'open' : Math.abs(st.amount - s.net) < 1 ? 'done' : 'changed'
  const ratios = monthRatios(h, period)
  const months = Array.from({ length: 6 }, (_, i) => shiftMonth(period, -i))

  const byCat = useMemo(() => {
    const m = new Map<string, number>()
    for (const e of list) {
      const id = c.main(e.categoryId)?.id ?? '__okat'
      m.set(id, (m.get(id) ?? 0) - e.amount)
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [list, c])

  const headline = flowText(h, s.net, kr)

  const copy = () => {
    const lines = [
      `Gemensamma kostnader ${monthLabel(period)}: ${kr(s.total)}`,
      `Fördelning efter inkomst: ${ratios.map((r) => `${me} ${formatPct(r.me * 100, 0)}, ${pa} ${formatPct(r.partner * 100, 0)}${ratios.length > 1 ? ` från ${r.from}` : ''}`).join('; ')}`,
      `${me} har betalat ${kr(s.paid.me)} och ska bära ${kr(s.carry.me)}`,
      `${pa} har betalat ${kr(s.paid.partner)} och ska bära ${kr(s.carry.partner)}`,
      headline
    ]
    navigator.clipboard?.writeText(lines.join('\n'))
    toastOk('Sammanfattningen kopierades')
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)] items-stretch gap-4">
        <Card className="flex flex-col px-5 py-4" aria-label="Avräkning">
          <div className="text-label text-text2">Att betala för {monthLabel(period, 'name')}</div>
          <div className="num mt-0.5 text-[24px] font-semibold leading-tight" style={{ color: Math.abs(s.net) < 0.5 ? 'var(--text)' : 'var(--accent)' }}>{headline}</div>
          <div className="mt-1.5 text-[12.5px] text-text2">
            {status === 'done' && <span className="chip border-transparent bg-pos-soft text-pos">{st!.via === 'excel' ? 'Avräknad i Excel' : `Betald ${st!.date}`}</span>}
            {status === 'changed' && (
              <span className="chip h-auto whitespace-normal border-transparent bg-warn-soft py-0.5 text-warn">
                {st!.via === 'excel' ? 'Avräknad i Excel' : `Betald ${st!.date}`}: {flowText(h, st!.amount, kr)}. Kostnaderna har ändrats sedan dess – kvar att reglera: {flowText(h, s.net - st!.amount, kr)}
              </span>
            )}
            {status === 'open' && `${s.count} gemensamma kostnader · ${kr(s.total)} totalt`}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {status === 'open' || status === 'changed' ? (
              <Button
                variant="primary"
                disabled={s.count === 0}
                onClick={() => {
                  update((x) => void (x.household!.settled[period] = { amount: Math.round(s.net * 100) / 100, date: isoDate(new Date()) }), `avräkning ${period}`)
                  toastUndo(`${cap(monthLabel(period))} markerad som betald`)
                }}
              >
                <Icon name="check" size={14} stroke={2} />
                {status === 'changed' ? 'Markera som betald igen' : 'Markera som betald'}
              </Button>
            ) : (
              <Button onClick={() => update((x) => void delete x.household!.settled[period], `ångrad betalning ${period}`)}>Ångra betald</Button>
            )}
            <Button onClick={copy} disabled={s.count === 0}>Kopiera sammanfattning</Button>
          </div>
          {byCat.length > 0 && (
            <section aria-label="Per kategori" className="mt-4 border-t border-line pt-3">
              <h3 className="m-0 text-[12.5px] font-semibold">Per kategori</h3>
            <div className="mt-2 flex flex-col gap-2">
              {byCat.map(([id, v]) => (
                <div key={id} className="grid grid-cols-[1fr_auto] gap-x-2 gap-y-1 text-[12.5px]">
                  <span className="flex min-w-0 items-center gap-1.5 truncate">
                    <CatSwatch id={id === '__okat' ? null : id} />
                    {id === '__okat' ? 'Okategoriserad' : c.name(id)}
                  </span>
                  <span className="num font-medium">{kr(v)}</span>
                  <span className="col-span-2">
                    <Bar pct={(v / byCat[0][1]) * 100} color={c.hex(id === '__okat' ? null : id)} h={3} />
                  </span>
                </div>
              ))}
            </div>
            </section>
          )}
        </Card>

        <Card className="px-4 py-3.5" aria-label="Fördelning">
          <CardTitle right={<Link to="/gemensamt/fordelning" className="text-label text-accent no-underline">Ändra</Link>}>Fördelning</CardTitle>
          <div className="mt-1 text-label text-text2">
            {ratios.length === 1 ? (
              <span className="num">
                Efter inkomst efter skatt: {Math.round(ratios[0].me * 100)} / {Math.round(ratios[0].partner * 100)}
              </span>
            ) : (
              <>
                Efter inkomst efter skatt, ny inkomst under månaden:
                {ratios.map((r, i) => {
                  const end = ratios[i + 1] ? Number(ratios[i + 1].from.slice(8)) - 1 : new Date(Number(period.slice(0, 4)), Number(period.slice(5)), 0).getDate()
                  return (
                    <span key={r.from} className="num block">
                      {Number(r.from.slice(8))}–{end} {monthLabel(period, 'short')}: {Math.round(r.me * 100)} / {Math.round(r.partner * 100)}
                    </span>
                  )
                })}
              </>
            )}
          </div>
          <table className="num mt-3 w-full border-collapse text-[12.5px]">
            <thead>
              <tr className="text-text2">
                <th className="pb-1.5 text-left font-normal" />
                <th className="pb-1.5 text-right font-normal">Betalat</th>
                <th className="pb-1.5 text-right font-normal">Ska bära</th>
              </tr>
            </thead>
            <tbody>
              {(['me', 'partner'] as Who[]).map((w) => (
                <tr key={w} className="border-t border-line">
                  <td className="py-1.5 font-medium">{whoName(h, w)}</td>
                  <td className="py-1.5 text-right">{kr(s.paid[w])}</td>
                  <td className="py-1.5 text-right">{kr(s.carry[w])}</td>
                </tr>
              ))}
              <tr className="border-t border-line font-semibold">
                <td className="py-1.5">Totalt</td>
                <td className="py-1.5 text-right">{kr(s.total)}</td>
                <td className="py-1.5 text-right">{kr(s.carry.me + s.carry.partner)}</td>
              </tr>
            </tbody>
          </table>
          <div className="mt-2 text-small text-text3">Skillnaden mellan vad {pa} ska bära och har betalat är det som ska betalas mellan er.</div>
        </Card>

        <Card className="px-4 py-3.5" aria-label="Senaste månaderna">
          <CardTitle>Senaste månaderna</CardTitle>
          <div className="mt-2 flex flex-col">
            {months.map((m) => {
              const ms = settle(h, byMonth.get(m) ?? [])
              const sm = h.settled[m]
              const stat = !ms.count ? '' : !sm ? 'Ej betald' : Math.abs(sm.amount - ms.net) < 1 ? 'Betald' : 'Ändrad efter betalning'
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPeriod(m)}
                  aria-current={m === period ? 'true' : undefined}
                  className="grid cursor-pointer grid-cols-[1fr_auto] items-center gap-x-2 rounded-md border-0 bg-transparent px-2 py-1.5 text-left text-[12.5px] text-text hover:bg-surface2"
                  style={{ background: m === period ? 'var(--accentSoft)' : undefined }}
                >
                  <span className="font-medium">{cap(monthLabel(m))}</span>
                  <span className="num font-medium">{ms.count ? (Math.abs(ms.net) < 0.5 ? 'Kvitt' : `${ms.net > 0 ? pa : me} ${kr(Math.abs(ms.net))}`) : '–'}</span>
                  <span className="text-small text-text3">{ms.count ? `${ms.count} poster · ${kr(ms.total)}` : 'Inga kostnader'}</span>
                  <span className={`text-small ${stat === 'Betald' ? 'text-pos' : stat === 'Ej betald' ? 'text-text3' : 'text-warn'}`}>{stat}</span>
                </button>
              )
            })}
          </div>
        </Card>
      </div>

        <Card className="overflow-hidden" aria-label="Gemensamma kostnader">
        <div className="flex items-center gap-3 border-b border-line px-4 py-2.5">
          <h2 className="m-0 text-[13px] font-semibold">Gemensamma kostnader</h2>
          <Segmented
            label="Betalat av"
            value={who || 'alla'}
            onChange={(v) => setWho(v === 'alla' ? '' : (v as Who))}
            options={[
              { value: 'alla', label: 'Alla' },
              { value: 'me', label: me },
              { value: 'partner', label: pa }
            ]}
          />
          <span className="flex-1" />
          <Link className="btn" to="/import?till=gemensamt">
            <Icon name="download" size={14} stroke={1.8} />
            Importera fil
          </Link>
          <Button variant="primary" onClick={() => setAdding(true)}>
            + Lägg till
          </Button>
        </div>
        <div role="table" aria-label="Gemensamma kostnader" className="text-[13px]">
          <div role="row" className="grid border-b border-line" style={{ gridTemplateColumns: GRID }}>
            {['Datum', 'Beskrivning', 'Kategori', 'Betalat av', 'Fördelning'].map((x) => (
              <div key={x} role="columnheader" className={`th flex items-center border-0 ${x === 'Datum' ? 'pl-4' : ''}`}>{x}</div>
            ))}
            <div role="columnheader" className="th flex items-center justify-end border-0">Belopp</div>
            <div role="columnheader" className="th flex items-center justify-end border-0">{genitive(pa)} del</div>
            <div role="columnheader" className="th border-0" aria-label="Åtgärder" />
          </div>
          {shown.length === 0 ? (
            <div className="px-4 py-8 text-center text-text2">
              {list.length === 0 ? (
                <>
                  Inga gemensamma kostnader i {monthLabel(period, 'name')}.{' '}
                  {period < monthKey(h.start) ? `Dina transaktioner delas automatiskt från ${h.start}.` : 'Lägg till en kostnad, importera en fil eller dela transaktioner från vyn Transaktioner.'}
                </>
              ) : (
                `Inget betalat av ${whoName(h, who as Who)} i ${monthLabel(period, 'name')}.`
              )}
            </div>
          ) : (
            shown.map((e) => <Row key={e.key} h={h} e={e} />)
          )}
          {shown.length > 0 && (
            <div role="row" className="num grid items-center bg-surface2 font-semibold" style={{ gridTemplateColumns: GRID, height: 34 }}>
              <div role="cell" className="pl-4">Summa</div>
              <div role="cell" className="px-3 font-normal text-text2">{shown.length} poster</div>
              <div role="cell" />
              <div role="cell" />
              <div role="cell" />
              <div role="cell" className="px-3 text-right">{kr(shown.reduce((a, e) => a + e.amount, 0), { decimals: 2, sign: true })}</div>
              <div role="cell" className="px-3 text-right">{kr(shown.reduce((a, e) => a + entryShare(h, e).partner, 0), { decimals: 2 })}</div>
              <div role="cell" />
            </div>
          )}
        </div>
      </Card>

      {adding && <AddDialog h={h} month={period} onClose={() => setAdding(false)} />}
    </div>
  )
}

function Row({ h, e }: { h: Household; e: Entry }) {
  const update = useStore((s) => s.update)
  const privateLocked = useStore((s) => s.privateLocked)
  const { kr } = useMoney()
  const c = useCats()
  const share = entryShare(h, e)
  const src = e.txId ? (e.auto ? 'Ditt konto · via kategori' : 'Ditt konto') : e.importId ? (h.imports.find((i) => i.id === e.importId)?.source === 'excel' ? 'Excel' : 'Importerad') : 'Manuell'
  return (
    <div role="row" className="grid items-center border-b border-line" style={{ gridTemplateColumns: GRID, minHeight: 40 }}>
      <div role="cell" className="num whitespace-nowrap pl-4 text-text2">{e.date}</div>
      <div role="cell" className="min-w-0 px-3 py-1">
        {e.txId && !privateLocked ? (
          <Link to={`/transaktioner?tx=${e.txId}`} className="block truncate font-medium text-text no-underline hover:underline" title="Öppna bland dina transaktioner">
            {e.description}
          </Link>
        ) : (
          <div className="truncate font-medium">{e.description}</div>
        )}
        <div className="truncate text-small text-text3">{src}{e.note ? ` · ${e.note}` : ''}</div>
      </div>
      <div role="cell" className="min-w-0 px-3">
        {e.itemId ? (
          <CategorySelect
            value={e.categoryId ?? ''}
            placeholder="Ingen kategori"
            onChange={(v) => update((x) => void (x.household!.items.find((i) => i.id === e.itemId)!.categoryId = v || null), 'ändrad kategori')}
            className="h-7 w-full text-[12.5px]"
          />
        ) : (
          <span className="flex min-w-0 items-center gap-1.5 truncate text-text2">
            <CatSwatch id={e.categoryId} />
            {c.name(e.categoryId)}
          </span>
        )}
      </div>
      <div role="cell" className="truncate px-3">{whoName(h, e.paidBy)}</div>
      <div role="cell" className="px-3">
        <select className="f h-7 w-full text-[12.5px]" aria-label={`Fördelning för ${e.description}`} value={e.split} onChange={(ev) => update((x) => setEntrySplit(x, e.key, ev.target.value as Split), 'ändrad fördelning')}>
          {(['inkomst', 'lika', 'me', 'partner'] as Split[]).map((sp) => (
            <option key={sp} value={sp}>{splitLabel(h, sp, e.date, true)}</option>
          ))}
        </select>
      </div>
      <div role="cell" className="num px-3 text-right font-medium" style={{ color: e.amount > 0 ? 'var(--pos)' : undefined }}>{kr(e.amount, { decimals: 2, sign: true })}</div>
      <div role="cell" className="num px-3 text-right text-text2">{kr(share.partner, { decimals: 2 })}</div>
      <div role="cell" className="flex justify-center">
        <button
          type="button"
          aria-label={`Ta bort ${e.description} från det gemensamma`}
          title={e.txId ? 'Ta bort från det gemensamma (finns kvar bland dina transaktioner)' : 'Ta bort'}
          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-text3 hover:bg-surface2 hover:text-neg"
          onClick={() => {
            update((x) => removeEntries(x, [e.key]), 'borttagen gemensam kostnad')
            toastUndo(e.txId ? `${e.description} togs bort från det gemensamma · finns kvar bland dina transaktioner` : `${e.description} togs bort`)
          }}
        >
          <Icon name="close" size={12} />
        </button>
      </div>
    </div>
  )
}

function AddDialog({ h, month, onClose }: { h: Household; month: string; onClose: () => void }) {
  const update = useStore((s) => s.update)
  const today = isoDate(new Date())
  const [date, setDate] = useState(monthKey(today) === month ? today : `${month}-01`)
  const [desc, setDesc] = useState('')
  const [amt, setAmt] = useState('')
  const [paidBy, setPaidBy] = useState<Who>('me')
  const [split, setSplit] = useState<Split>('inkomst')
  const [cat, setCat] = useState('')
  const [refund, setRefund] = useState(false)
  const v = parseAmount(amt)
  const ok = !!date && desc.trim() !== '' && v !== null && v !== 0
  return (
    <Dialog open onClose={onClose} title="Lägg till gemensam kostnad" width={460}>
      <form
        className="mt-3 flex flex-col gap-3"
        onSubmit={(ev) => {
          ev.preventDefault()
          if (!ok) return
          const amount = Math.round(Math.abs(v!) * 100) / 100
          update((x) => void x.household!.items.push({ id: uid('g'), date, description: desc.trim(), amount: refund ? amount : -amount, paidBy, split, categoryId: cat || null }), 'ny gemensam kostnad')
          toastUndo(`${desc.trim()} lades till`)
          onClose()
        }}
      >
        <div className="grid grid-cols-[140px_1fr] gap-2">
          <Field label="Datum">
            <input type="date" className="f h-[30px]" value={date} onChange={(e) => setDate(e.target.value)} required />
          </Field>
          <Field label="Beskrivning">
            <input className="f h-[30px]" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="t.ex. Ica Maxi" autoFocus />
          </Field>
        </div>
        <div className="grid grid-cols-[140px_1fr] items-end gap-2">
          <Field label="Belopp (kr)">
            <input className="f num h-[30px]" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} placeholder="0,00" />
          </Field>
          <label className="flex h-[30px] items-center gap-2 text-[12.5px]">
            <input type="checkbox" checked={refund} onChange={() => setRefund(!refund)} /> Återbetalning (minskar kostnaderna)
          </label>
        </div>
        <div className="flex flex-col gap-1 text-label text-text2">
          Betalat av
          <Segmented label="Betalat av" value={paidBy} onChange={setPaidBy} options={[{ value: 'me', label: h.myName }, { value: 'partner', label: h.partnerName }]} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Fördelning">
            <select className="f h-[30px]" value={split} onChange={(e) => setSplit(e.target.value as Split)}>
              {(['inkomst', 'lika', 'me', 'partner'] as Split[]).map((sp) => (
                <option key={sp} value={sp}>{splitLabel(h, sp, date)}</option>
              ))}
            </select>
          </Field>
          <Field label="Kategori">
            <CategorySelect value={cat} onChange={setCat} placeholder="Ingen kategori" style={{ height: 30 }} />
          </Field>
        </div>
        <p className="m-0 text-small text-text3">Posten finns bara i den gemensamma ekonomin, inte bland dina transaktioner.</p>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Avbryt</Button>
          <Button type="submit" variant="primary" disabled={!ok}>
            Lägg till
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

/** Första gången: namn, inkomster och vad som delas automatiskt. */
function Setup() {
  const update = useStore((s) => s.update)
  const profile = useStore((s) => s.profile)
  const c = useCats()
  const today = isoDate(new Date())
  const [myName, setMyName] = useState(profile?.name && !/demo/i.test(profile.name) ? profile.name : '')
  const [partnerName, setPartnerName] = useState('')
  const [mine, setMine] = useState('')
  const [theirs, setTheirs] = useState('')
  const [start, setStart] = useState(`${monthKey(today)}-01`)
  const [cats, setCats] = useState<string[]>(() => ['boende', 'liv'].filter((id) => c.byId.has(id)))
  const [excel, setExcel] = useState<PendingExcel | null>(null)
  const a = parseAmount(mine)
  const b = parseAmount(theirs)
  const ok = myName.trim() && partnerName.trim() && a !== null && a > 0 && b !== null && b > 0 && !!start
  return (
    <div className="mx-auto max-w-[720px]">
      <Card className="px-6 py-5" aria-label="Kom igång med gemensam ekonomi">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-accent-soft text-accent">
            <Icon name="people" size={20} />
          </span>
          <div>
            <h2 className="m-0 text-title2 font-semibold">Gemensam ekonomi</h2>
            <p className="m-0 text-text2">Dela kostnader med din sambo efter inkomst och se varje månad vem som ska betala vad.</p>
          </div>
        </div>
        <form
          className="mt-5 flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (!ok) return
            update((x) => void (x.household = newHousehold({ myName: myName.trim(), partnerName: partnerName.trim(), start, myIncome: a!, partnerIncome: b!, autoCats: cats })), 'gemensam ekonomi startad')
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label="Ditt namn">
              <input className="f h-[30px]" value={myName} onChange={(e) => setMyName(e.target.value)} />
            </Field>
            <Field label="Sambons namn">
              <input className="f h-[30px]" value={partnerName} onChange={(e) => setPartnerName(e.target.value)} />
            </Field>
            <Field label="Din inkomst efter skatt, kr/mån">
              <input className="f num h-[30px]" inputMode="numeric" value={mine} onChange={(e) => setMine(e.target.value)} />
            </Field>
            <Field label="Sambons inkomst efter skatt, kr/mån">
              <input className="f num h-[30px]" inputMode="numeric" value={theirs} onChange={(e) => setTheirs(e.target.value)} />
            </Field>
          </div>
          <Field label="Starta från" className="w-[180px]">
            <input type="date" className="f h-[30px]" value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <div>
            <div className="mb-1.5 text-label text-text2">Dina transaktioner i de här kategorierna delas automatiskt från startdatumet. Du kan ändra det sedan och dela eller ta bort enskilda transaktioner.</div>
            <CategoryPicker value={cats} onChange={setCats} />
          </div>
          <div className="flex justify-end">
            <Button type="submit" variant="primary" disabled={!ok}>
              Starta gemensam ekonomi
            </Button>
          </div>
        </form>
      </Card>
      <Card className="mt-4 flex items-center gap-4 px-6 py-4" aria-label="Läs in från Excel">
        <div className="flex-1">
          <div className="font-semibold">Har ni skött det i Excel?</div>
          <div className="text-[12.5px] text-text2">Läs in ert underlag med översiktsblad och månadsblad. Namn, inkomster och varje månads kostnader hämtas därifrån, och era tidigare månader hamnar i avräkningen. Dina privata transaktioner påverkas inte.</div>
        </div>
        <PickExcelButton onPicked={setExcel}>Läs in Excel-underlag…</PickExcelButton>
      </Card>
      {excel && <ExcelImportDialog pending={excel} autoCats={cats} onClose={() => setExcel(null)} />}
    </div>
  )
}

/** Utgiftskategorier att bocka i. En huvudkategori omfattar alla sina underkategorier. */
export function CategoryPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const c = useCats()
  const set = new Set(value)
  const mains = c.cats.filter((x) => !x.parentId && x.type === 'utgift')
  const toggle = (id: string, on: boolean, kids: string[] = []) => {
    const next = new Set(set)
    if (on) {
      next.add(id)
      kids.forEach((k) => next.delete(k))
    } else {
      next.delete(id)
      kids.forEach((k) => next.delete(k))
    }
    onChange([...next])
  }
  return (
    <div className="grid grid-cols-3 gap-x-4 gap-y-3 rounded-lg border border-line px-3.5 py-3">
      {mains.map((m) => {
        const kids = c.cats.filter((k) => k.parentId === m.id)
        const all = set.has(m.id)
        return (
          <div key={m.id} className="text-[12.5px]">
            <label className="flex items-center gap-1.5 font-semibold">
              <input type="checkbox" checked={all} onChange={(e) => toggle(m.id, e.target.checked, kids.map((k) => k.id))} />
              <CatSwatch id={m.id} />
              {m.name}
            </label>
            {kids.map((k) => (
              <label key={k.id} className="ml-5 mt-1 flex items-center gap-1.5 text-text2">
                <input type="checkbox" checked={all || set.has(k.id)} disabled={all} onChange={(e) => toggle(k.id, e.target.checked)} />
                {k.name}
              </label>
            ))}
          </div>
        )
      })}
    </div>
  )
}
