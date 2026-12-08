import { useMemo, useState } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Topbar } from '@/components/layout/Topbar'
import { TipBox, axisProps, gridProps } from '@/components/charts/ChartTooltip'
import { Dialog } from '@/components/ui/dialog'
import { Bar, Button, Card, CardTitle, EmptyState, Field } from '@/components/ui/primitives'
import { toastUndo } from '@/components/ui/toast'
import { addDays, cap, daysBetween, formatNumber, isoDate, monthLabel, parseAmount, shiftMonth } from '@/lib/format'
import { useMoney } from '@/lib/hooks'
import { LOAN_KINDS, loanBalanceAt, loanTotals, monthlyInterest, monthsToPayoff, pushPoint, rateShock } from '@/lib/loans'
import type { Loan, Property } from '@/lib/types'
import { uid } from '@/lib/utils'
import { useData, useStore } from '@/store'

const pct = (n: number, dec = 2) => `${formatNumber(n, dec)} %`

/** Lån och bolån: ränta, amortering, belåningsgrad och vad en ränteändring betyder. */
export function Lan() {
  const d = useData()
  const { kr, hide } = useMoney()
  const today = isoDate(new Date())
  const loans = d.loans ?? []
  const t = loanTotals(loans, d.property)
  const [edit, setEdit] = useState<Loan | 'new' | null>(null)
  const [editHome, setEditHome] = useState(false)
  const [delta, setDelta] = useState(1)
  const shock = rateShock(loans, delta)

  const hist = useMemo(() => {
    const cur = today.slice(0, 7)
    return Array.from({ length: 24 }, (_, i) => {
      const key = shiftMonth(cur, i - 23)
      const date = key === cur ? today : addDays(`${shiftMonth(key, 1)}-01`, -1)
      return { key, label: monthLabel(key, 'short'), debt: loans.reduce((s, l) => s + loanBalanceAt(l, date), 0) }
    })
  }, [loans, today])

  return (
    <>
      <Topbar title="Lån" />
      <main className="flex flex-1 flex-col gap-4 overflow-auto px-7 pb-7 pt-5 [&>*]:shrink-0">
        {!loans.length ? (
          <EmptyState icon="house" title="Inga lån tillagda" actions={<Button variant="primary" onClick={() => setEdit('new')}>Lägg till lån</Button>}>
            Lägg till bolån, billån eller studielån för att se räntekostnad efter skatt, belåningsgrad och vad en högre ränta skulle kosta. Uppgifterna finns hos banken eller CSN.
          </EmptyState>
        ) : (
          <>
            <div className="grid grid-cols-4 gap-4">
              <Card className="px-[18px] py-4">
                <div className="text-label text-text2">Total skuld</div>
                <div className="num mt-1 text-kpi font-semibold tracking-[-.01em]">{kr(t.debt)}</div>
                <div className="num mt-0.5 text-label text-text2">snittränta {pct(t.avgRate)}</div>
              </Card>
              <Card className="px-[18px] py-4">
                <div className="text-label text-text2">Ränta per månad efter skatt</div>
                <div className="num mt-1 text-kpi font-semibold tracking-[-.01em]">{kr(t.interestMonthNet)}</div>
                <div className="num mt-0.5 text-label text-text2">{kr(t.interestMonth)} före skattereduktion</div>
              </Card>
              <Card className="px-[18px] py-4">
                <div className="text-label text-text2">Amortering per månad</div>
                <div className="num mt-1 text-kpi font-semibold tracking-[-.01em]">{kr(t.amortMonth)}</div>
                <div className="num mt-0.5 text-label" style={{ color: t.amortMonth + 1 < t.requiredAmortMonth ? 'var(--neg)' : 'var(--text2)' }}>
                  {t.requiredAmortPct ? `Krav ${t.requiredAmortPct} %: ${kr(t.requiredAmortMonth)} per månad` : t.ltv !== null ? 'Inget amorteringskrav (under 50 %)' : 'Ange bostadens värde för kravet'}
                </div>
              </Card>
              <button type="button" onClick={() => setEditHome(true)} className="card block cursor-pointer px-[18px] py-4 text-left text-text hover:border-accent">
                <div className="text-label text-text2">Belåningsgrad</div>
                <div className="num mt-1 text-kpi font-semibold tracking-[-.01em]">{t.ltv === null ? '–' : pct(t.ltv * 100, 0)}</div>
                <div className="num mt-0.5 text-label text-accent">{d.property ? `${kr(d.property.value)} · ändra värde` : 'Ange bostadens värde →'}</div>
              </button>
            </div>

            <Card className="overflow-hidden" aria-label="Lån">
              <CardTitle className="px-[18px] pb-2.5 pt-3.5" right={<Button className="h-7" onClick={() => setEdit('new')}>Lägg till lån</Button>}>
                Lån
              </CardTitle>
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <th className="th pl-[18px]">Lån</th>
                    <th className="th text-right">Skuld</th>
                    <th className="th text-right">Ränta</th>
                    <th className="th text-right">Ränta/mån</th>
                    <th className="th text-right">Amortering/mån</th>
                    <th className="th text-right">Betalt</th>
                    <th className="th pr-[18px]" />
                  </tr>
                </thead>
                <tbody>
                  {loans.map((l) => {
                    const m = monthsToPayoff(l)
                    const left = l.fixedUntil ? daysBetween(today, l.fixedUntil) : null
                    return (
                      <tr key={l.id} className="hover:bg-surface2">
                        <td className="td pl-[18px]">
                          <div className="font-medium">{l.name}</div>
                          <div className="text-[11px] text-text3">
                            {l.lender} · {l.kind} · uppdaterat {l.updatedAt}
                          </div>
                        </td>
                        <td className="td num text-right font-medium">{kr(l.balance)}</td>
                        <td className="td num text-right">
                          {pct(l.rate)}
                          <div className="text-[11px]" style={{ color: left !== null && left <= 60 ? 'var(--warn)' : 'var(--text3)' }}>
                            {l.fixedUntil ? `bunden t.o.m. ${l.fixedUntil}` : 'rörlig'}
                          </div>
                        </td>
                        <td className="td num text-right">{kr(monthlyInterest(l))}</td>
                        <td className="td num text-right">{kr(l.amortization)}</td>
                        <td className="td num text-right text-text2">{m === null ? 'amorteras inte' : m === 0 ? 'betalt' : m >= 12 ? `om ${Math.round(m / 12)} år` : `om ${m} mån`}</td>
                        <td className="td pr-[18px] text-right">
                          <Button variant="ghost" className="h-7 px-2" onClick={() => setEdit(l)}>
                            Ändra
                          </Button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </Card>

            <div className="grid grid-cols-3 gap-4">
              <Card className="px-[18px] py-4" aria-label="Om räntan ändras">
                <CardTitle>Om räntan ändras</CardTitle>
                <div className="mt-3 flex items-center gap-3">
                  <input type="range" min={-2} max={4} step={0.25} value={delta} onChange={(e) => setDelta(Number(e.target.value))} aria-label="Ränteändring i procentenheter" className="flex-1" />
                  <span className="num w-[112px] whitespace-nowrap text-right font-semibold">
                    {delta > 0 ? '+' : delta < 0 ? '−' : '±'}
                    {formatNumber(Math.abs(delta), 2)} %-enh.
                  </span>
                </div>
                <dl className="num mt-3 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 text-[12.5px]">
                  <dt className="text-text2">Ränta efter skatt i dag</dt>
                  <dd className="m-0 text-right">{kr(shock.before)} /mån</dd>
                  <dt className="text-text2">Med ändringen</dt>
                  <dd className="m-0 text-right">{kr(shock.after)} /mån</dd>
                  <dt className="border-t border-line pt-1.5 font-semibold">Skillnad</dt>
                  <dd className="m-0 border-t border-line pt-1.5 text-right font-semibold" style={{ color: shock.diff > 0 ? 'var(--neg)' : 'var(--pos)' }}>
                    {kr(shock.diff, { sign: true })} /mån
                  </dd>
                </dl>
                <p className="mb-0 mt-3 text-label text-text3">Gäller alla lån samtidigt, även bundna (när bindningstiden löper ut). Efter skattereduktion på 30 % (21 % på räntor över 100 000 kr per år). Studielån ger ingen reduktion.</p>
              </Card>
              <Card className="px-[18px] py-4" aria-label="Belåningsgrad">
                <CardTitle right={<Button variant="ghost" className="h-6 px-1.5 text-label" onClick={() => setEditHome(true)}>Ändra värde</Button>}>Belåningsgrad och amorteringskrav</CardTitle>
                {t.ltv === null ? (
                  <p className="mt-3 text-text2">{t.mortgage ? 'Ange bostadens värde för att se belåningsgraden.' : 'Inga bolån tillagda.'}</p>
                ) : (
                  <>
                    <div className="mt-4">
                      <Bar pct={t.ltv * 100 / 0.9} h={8} color={t.ltv > 0.7 ? 'var(--warn)' : 'var(--accent)'} />
                      <div className="num mt-1 flex justify-between text-[11px] text-text3">
                        <span>0 %</span>
                        <span>50 %</span>
                        <span>70 %</span>
                        <span>90 %</span>
                      </div>
                    </div>
                    <p className="mb-0 mt-3 text-[12.5px] text-text2">
                      Bolån {kr(t.mortgage)} på en bostad värd {kr(d.property!.value)} ger {pct(t.ltv * 100, 1)}.{' '}
                      {t.requiredAmortPct ? `Över ${t.requiredAmortPct === 2 ? 70 : 50} % ska minst ${t.requiredAmortPct} % av lånet amorteras per år.` : 'Under 50 % finns inget amorteringskrav.'} Till 50 % återstår {kr(Math.max(0, t.mortgage - d.property!.value * 0.5))}.
                    </p>
                    <p className="mb-0 mt-2 text-label text-text3">Förenklat: banken räknar på värdet när lånet togs eller värderades om. Andra regler för höga skulder jämfört med inkomsten kan gälla; kontrollera med banken.</p>
                  </>
                )}
              </Card>
              <Card className="px-[18px] pb-3 pt-4" aria-label="Skuld över tid">
                <CardTitle>Skuld över tid</CardTitle>
                <div className="mt-3 h-[170px]">
                  <ResponsiveContainer>
                    <LineChart data={hist} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                      <CartesianGrid {...gridProps} />
                      <XAxis dataKey="label" {...axisProps} interval={5} />
                      <YAxis {...axisProps} width={60} tickFormatter={(v: number) => (hide ? '••••' : `${formatNumber(v / 1000)} tkr`)} domain={['auto', 'auto']} />
                      <Tooltip content={({ active, payload }) => (active && payload?.length ? <TipBox title={cap(monthLabel((payload[0].payload as { key: string }).key))} rows={[{ label: 'Skuld', value: kr((payload[0].payload as { debt: number }).debt) }]} /> : null)} />
                      <Line dataKey="debt" stroke="var(--neg)" strokeWidth={2} dot={false} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </Card>
            </div>
          </>
        )}
      </main>
      {edit && <LoanDialog loan={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
      {editHome && <PropertyDialog property={d.property} onClose={() => setEditHome(false)} />}
    </>
  )
}

function LoanDialog({ loan, onClose }: { loan: Loan | null; onClose: () => void }) {
    const update = useStore((s) => s.update)
    const today = isoDate(new Date())
    const [f, setF] = useState({
      name: loan?.name ?? '',
      lender: loan?.lender ?? '',
      kind: loan?.kind ?? ('bolån' as Loan['kind']),
      balance: loan ? formatNumber(loan.balance) : '',
      rate: loan ? formatNumber(loan.rate, 2) : '',
      amortization: loan ? formatNumber(loan.amortization) : '',
      fixedUntil: loan?.fixedUntil ?? ''
    })
    const bal = parseAmount(f.balance)
    const rate = parseAmount(f.rate)
    const am = parseAmount(f.amortization || '0')
    const ok = f.name.trim() && bal !== null && bal >= 0 && rate !== null && rate >= 0 && rate < 40 && am !== null && am >= 0 && (!f.fixedUntil || /^\d{4}-\d{2}-\d{2}$/.test(f.fixedUntil))
    const save = () => {
      if (!ok) return
      update((x) => {
        x.loans ??= []
        const base = { name: f.name.trim().slice(0, 80), lender: f.lender.trim().slice(0, 80), kind: f.kind, balance: bal!, rate: rate!, amortization: am!, fixedUntil: f.fixedUntil || undefined, updatedAt: today }
        const cur = loan && x.loans.find((l) => l.id === loan.id)
        if (cur) {
          if (cur.balance !== bal) cur.history = pushPoint(cur.history.length ? cur.history : [{ date: cur.updatedAt, value: cur.balance }], today, bal!)
          Object.assign(cur, base)
          if (!f.fixedUntil) delete cur.fixedUntil
        } else x.loans.push({ id: uid(), ...base, history: [{ date: today, value: bal! }] })
      }, loan ? `Ändra ${loan.name}` : 'Lägg till lån')
      toastUndo(loan ? `${f.name} uppdaterat` : `${f.name} tillagt`)
      onClose()
    }
    const remove = () => {
      update((x) => (x.loans = (x.loans ?? []).filter((l) => l.id !== loan!.id)), `Ta bort ${loan!.name}`)
      toastUndo(`${loan!.name} borttaget`)
      onClose()
    }
    const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value })
    return (
      <Dialog open onClose={onClose} title={loan ? `Ändra ${loan.name}` : 'Lägg till lån'} width={440}>
        <form
          className="mt-3 grid grid-cols-2 gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <Field label="Namn" className="col-span-2">
            <input className="f h-[30px]" autoFocus value={f.name} onChange={set('name')} placeholder="Bolån del 1" maxLength={80} />
          </Field>
          <Field label="Långivare">
            <input className="f h-[30px]" value={f.lender} onChange={set('lender')} placeholder="Banken" maxLength={80} />
          </Field>
          <Field label="Typ">
            <select className="f h-[30px]" value={f.kind} onChange={set('kind')}>
              {LOAN_KINDS.map((k) => (
                <option key={k} value={k}>
                  {cap(k)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Skuld i dag (kr)">
            <input className="f num h-[30px] text-right" value={f.balance} onChange={set('balance')} inputMode="decimal" />
          </Field>
          <Field label="Ränta (%)">
            <input className="f num h-[30px] text-right" value={f.rate} onChange={set('rate')} inputMode="decimal" placeholder="3,05" />
          </Field>
          <Field label="Amortering per månad (kr)">
            <input className="f num h-[30px] text-right" value={f.amortization} onChange={set('amortization')} inputMode="decimal" />
          </Field>
          <Field label="Bunden till och med (tomt = rörlig)">
            <input className="f num h-[30px]" type="date" value={f.fixedUntil} onChange={set('fixedUntil')} />
          </Field>
          <p className="col-span-2 m-0 text-label text-text3">När du ändrar skulden sparas det tidigare värdet, så att skulden och nettoförmögenheten kan visas över tid.</p>
          <div className="col-span-2 flex items-center gap-2">
            {loan && (
              <Button variant="danger" onClick={remove}>
                Ta bort
              </Button>
            )}
            <div className="flex-1" />
            <Button onClick={onClose}>Avbryt</Button>
            <Button variant="primary" type="submit" disabled={!ok}>
              Spara
            </Button>
          </div>
        </form>
      </Dialog>
    )
  }

function PropertyDialog({ property, onClose }: { property?: Property; onClose: () => void }) {
    const update = useStore((s) => s.update)
    const today = isoDate(new Date())
    const [name, setName] = useState(property?.name ?? 'Bostaden')
    const [v, setV] = useState(property ? formatNumber(property.value) : '')
    const n = parseAmount(v)
    return (
      <Dialog open onClose={onClose} title="Bostadens värde" width={400}>
        <form
          className="mt-3 flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (n === null || n < 0) return
            update((x) => {
              const prev = x.property
              x.property = { name: name.trim().slice(0, 80) || 'Bostaden', value: n, updatedAt: today, history: pushPoint(prev?.history, today, n) }
            }, 'Ändra bostadens värde')
            toastUndo('Bostadens värde uppdaterat')
            onClose()
          }}
        >
          <Field label="Namn">
            <input className="f h-[30px]" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          </Field>
          <Field label="Uppskattat marknadsvärde (kr)">
            <input className="f num h-[30px] text-right" autoFocus value={v} onChange={(e) => setV(e.target.value)} inputMode="decimal" />
          </Field>
          <p className="m-0 text-label text-text3">Används för belåningsgraden och räknas med i nettoförmögenheten. En värdering från mäklare eller banken går bra.</p>
          <div className="flex justify-end gap-2">
            {property && (
              <Button
                variant="danger"
                className="mr-auto"
                onClick={() => {
                  update((x) => delete x.property, 'Ta bort bostaden')
                  onClose()
                }}
              >
                Ta bort
              </Button>
            )}
            <Button onClick={onClose}>Avbryt</Button>
            <Button variant="primary" type="submit" disabled={n === null || n < 0}>
              Spara
            </Button>
          </div>
        </form>
      </Dialog>
    )
  }
