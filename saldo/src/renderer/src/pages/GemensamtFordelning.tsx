import { useState } from 'react'
import { Navigate } from 'react-router-dom'
import { Topbar } from '@/components/layout/Topbar'
import { Icon } from '@/components/ui/icon'
import { Button, Card, CardTitle, Field, Segmented } from '@/components/ui/primitives'
import { toastUndo } from '@/components/ui/toast'
import { isoDate, parseAmount } from '@/lib/format'
import { incomeAt, incomeShares, whoName, type Household, type Who } from '@/lib/household'
import { useMoney } from '@/lib/hooks'
import { uid } from '@/lib/utils'
import { CategoryPicker } from '@/pages/Gemensamt'
import { useData, useStore } from '@/store'

/** Inkomster, namn och vilka av dina transaktioner som delas automatiskt. */
export function GemensamtFordelning() {
  const d = useData()
  const h = d.household
  if (!h) return <Navigate to="/gemensamt" replace />
  return (
    <>
      <Topbar title="Fördelning" />
      <main className="flex-1 overflow-auto px-7 pb-7 pt-5">
        <div className="mx-auto flex max-w-[920px] flex-col gap-4">
          <Incomes h={h} />
          <AutoShare h={h} />
          <Names h={h} />
        </div>
      </main>
    </>
  )
}

function Incomes({ h }: { h: Household }) {
  const update = useStore((s) => s.update)
  const { kr } = useMoney()
  const today = isoDate(new Date())
  const [who, setWho] = useState<Who>('partner')
  const [amt, setAmt] = useState('')
  const [from, setFrom] = useState(today)
  const v = parseAmount(amt)
  const now = incomeShares(h, today)
  return (
    <Card className="px-5 py-4" aria-label="Inkomster efter skatt">
      <CardTitle>Inkomster efter skatt</CardTitle>
      <p className="mb-3 mt-1 text-[12.5px] text-text2">
        Kostnader med fördelningen ”Efter inkomst” delas i proportion till era inkomster efter skatt. En ny inkomst gäller från och med dagen du anger, så kostnader före det datumet räknas med den tidigare inkomsten.
      </p>
      <div className="mb-4 flex items-center gap-4 rounded-lg bg-surface2 px-4 py-3">
        <div className="flex-1">
          <div className="text-label text-text2">Fördelning i dag</div>
          <div className="num text-[20px] font-semibold">
            {h.myName} {Math.round(now.me * 100)} % · {h.partnerName} {Math.round(now.partner * 100)} %
          </div>
        </div>
        <div aria-hidden="true" className="flex h-2.5 w-[260px] overflow-hidden rounded-full">
          <span style={{ width: `${now.me * 100}%`, background: 'var(--accent)' }} />
          <span style={{ width: `${now.partner * 100}%`, background: '#D9822B' }} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4">
        {(['me', 'partner'] as Who[]).map((w) => {
          const list = h.incomes.filter((i) => i.who === w).sort((a, b) => (a.from < b.from ? 1 : -1))
          return (
            <section key={w} aria-label={`Inkomster ${whoName(h, w)}`}>
              <h3 className="mb-1.5 mt-0 text-[12.5px] font-semibold">{whoName(h, w)}</h3>
              <div className="divide-y divide-line rounded-lg border border-line">
                {list.map((i) => {
                  const active = (list.find((x) => x.from <= today) ?? list[list.length - 1]).id === i.id
                  return (
                    <div key={i.id} className="flex items-center gap-2 px-3 py-2 text-[12.5px]">
                      <span className="num flex-1">
                        {i.from > today ? 'Från ' : 'Sedan '}
                        {i.from}
                      </span>
                      {active && <span className="chip border-transparent bg-pos-soft text-pos">Gäller nu</span>}
                      {i.from > today && <span className="chip border-transparent bg-accent-soft text-accent">Kommande</span>}
                      <span className="num w-[110px] text-right font-medium">{kr(i.amount)}/mån</span>
                      <button
                        type="button"
                        aria-label={`Ta bort inkomsten från ${i.from}`}
                        disabled={list.length === 1}
                        className="flex h-6 w-6 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-text3 hover:text-neg disabled:cursor-default disabled:opacity-30"
                        onClick={() => {
                          update((x) => void (x.household!.incomes = x.household!.incomes.filter((y) => y.id !== i.id)), 'borttagen inkomst')
                          toastUndo('Inkomsten togs bort')
                        }}
                      >
                        <Icon name="close" size={12} />
                      </button>
                    </div>
                  )
                })}
              </div>
            </section>
          )
        })}
      </div>
      <form
        className="mt-4 flex flex-wrap items-end gap-3 border-t border-line pt-4"
        aria-label="Ny inkomst"
        onSubmit={(e) => {
          e.preventDefault()
          if (v === null || v <= 0 || !from) return
          update((x) => {
            const hh = x.household!
            hh.incomes = hh.incomes.filter((i) => !(i.who === who && i.from === from))
            hh.incomes.push({ id: uid('inc'), who, from, amount: Math.round(v) })
          }, 'ny inkomst')
          toastUndo(`Ny inkomst för ${whoName(h, who)} från ${from}`)
          setAmt('')
        }}
      >
        <div className="flex flex-col gap-1 text-label text-text2">
          Ny inkomst för
          <Segmented label="Person" value={who} onChange={setWho} options={[{ value: 'me', label: h.myName }, { value: 'partner', label: h.partnerName }]} />
        </div>
        <Field label="Efter skatt, kr/mån">
          <input className="f num h-[30px] w-[150px]" inputMode="numeric" value={amt} onChange={(e) => setAmt(e.target.value)} placeholder={String(incomeAt(h, who, today) ?? '')} />
        </Field>
        <Field label="Gäller från">
          <input type="date" className="f h-[30px]" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Button type="submit" variant="primary" disabled={v === null || v <= 0 || !from}>
          Spara inkomst
        </Button>
      </form>
    </Card>
  )
}

function AutoShare({ h }: { h: Household }) {
  const update = useStore((s) => s.update)
  return (
    <Card className="px-5 py-4" aria-label="Delas automatiskt">
      <CardTitle>Delas automatiskt</CardTitle>
      <p className="mb-3 mt-1 text-[12.5px] text-text2">
        Dina transaktioner i de här kategorierna räknas som gemensamma från startdatumet. Enskilda transaktioner kan du dela eller ta bort i vyn Transaktioner eller i avräkningen. Det du tar bort från det gemensamma finns kvar i din privata ekonomi.
      </p>
      <Field label="Startdatum" className="mb-3 w-[180px]">
        <input type="date" className="f h-[30px]" value={h.start} onChange={(e) => e.target.value && update((x) => void (x.household!.start = e.target.value), 'ändrat startdatum')} />
      </Field>
      <CategoryPicker value={h.autoCats} onChange={(v) => update((x) => void (x.household!.autoCats = v), 'ändrade kategorier')} />
    </Card>
  )
}

function Names({ h }: { h: Household }) {
  const update = useStore((s) => s.update)
  return (
    <Card className="px-5 py-4" aria-label="Namn">
      <CardTitle>Namn</CardTitle>
      <div className="mt-3 grid max-w-[480px] grid-cols-2 gap-3">
        <Field label="Du">
          <input className="f h-[30px]" defaultValue={h.myName} onBlur={(e) => e.target.value.trim() && update((x) => void (x.household!.myName = e.target.value.trim()))} />
        </Field>
        <Field label="Sambo">
          <input className="f h-[30px]" defaultValue={h.partnerName} onBlur={(e) => e.target.value.trim() && update((x) => void (x.household!.partnerName = e.target.value.trim()))} />
        </Field>
      </div>
    </Card>
  )
}
