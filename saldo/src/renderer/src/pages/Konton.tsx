import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Topbar } from '@/components/layout/Topbar'
import { BankIdQr, Waiting } from '@/components/ui/bankid'
import { Dialog } from '@/components/ui/dialog'
import { Button, Field, SuccessMark } from '@/components/ui/primitives'
import { reportSync, toastOk, toastUndo } from '@/components/ui/toast'
import { accountBalance, holdsBalance, totalBalance } from '@/lib/analytics'
import { addDays, daysBetween, formatNumber, isoDate, parseAmount } from '@/lib/format'
import { useMoney } from '@/lib/hooks'
import type { Account } from '@/lib/types'
import { uid } from '@/lib/utils'
import { accountFootprint, removeAccount } from '@/lib/actions'
import { Icon } from '@/components/ui/icon'
import { useData, useStore } from '@/store'
import { BANK_STYLE, connectBank, ebReady } from '@/lib/banksync'
import { consentDays, type EbBank } from '../../../shared/enablebanking'

export const BANKS: [string, string, string][] = [
  ['Handelsbanken', 'HB', '#1F4E8C'],
  ['SEB', 'SEB', '#3E7A3A'],
  ['Swedbank', 'SW', '#C8601D'],
  ['Nordea', 'N', '#1B3F8F'],
  ['Danske Bank', 'DB', '#123A63'],
  ['Länsförsäkringar', 'LF', '#1C5DA8'],
  ['ICA Banken', 'ICA', '#C4151C'],
  ['Skandiabanken', 'SK', '#2F6E6A'],
  ['Sparbanken Roslagen', 'SR', '#C8601D'],
  ['Avanza', 'AV', '#0D6E3F']
]

type Step = 'search' | 'confirm' | 'bankid' | 'done' | 'csv'
type Flow = { mode: 'add' | 'renew' | 'csv'; step: Step; bank?: string; renewId?: string } | null

export function Konton() {
  const d = useData()
  const update = useStore((s) => s.update)
  const sync = useStore((s) => s.sync)
  const syncing = useStore((s) => s.syncing)
  const { kr } = useMoney()
  const nav = useNavigate()
  const [sp, setSp] = useSearchParams()
  const [flow, setFlow] = useState<Flow>(null)
  const [manual, setManual] = useState<Account | 'new' | null>(null)
  const [del, setDel] = useState<Account | null>(null)
  const today = isoDate(new Date())

  useEffect(() => {
    if (sp.get('fornya')) {
      const a = d.accounts.find((x) => x.id === sp.get('fornya'))
      if (a) setFlow({ mode: 'renew', step: 'confirm', bank: a.bank, renewId: a.id })
      setSp({}, { replace: true })
    } else if (sp.get('lagg-till')) {
      setFlow({ mode: 'add', step: 'search' })
      setSp({}, { replace: true })
    }
  }, [sp, setSp, d.accounts])

  const total = totalBalance(d)
  const groups: { title: string; sub: string; items: Account[] }[] = [
    { title: 'Bankkonton', sub: 'Via Enable Banking', items: d.accounts.filter((a) => a.kind === 'bank') },
    { title: 'Manuella konton', sub: 'Saldo du anger själv', items: d.accounts.filter((a) => a.kind === 'manual') },
    { title: 'Importkällor', sub: 'Läser bara in transaktioner från fil. Har inget saldo och räknas inte in i förmögenheten.', items: d.accounts.filter((a) => !holdsBalance(a)) }
  ].filter((g) => g.items.length)
  const txStats = (id: string) => {
    let n = 0
    let first = ''
    let last = ''
    for (const t of d.transactions) {
      if (t.accountId !== id) continue
      n++
      if (!first || t.date < first) first = t.date
      if (t.date > last) last = t.date
    }
    return { n, first, last }
  }

  const status = (a: Account): { text: string; color: string; sub: string } => {
    if (a.kind === 'bank') {
      if (a.syncError) return { text: a.syncError, color: 'var(--neg)', sub: a.consentUntil ? `Samtycke t.o.m. ${a.consentUntil}` : '' }
      const left = a.consentUntil ? daysBetween(today, a.consentUntil) : 999
      if (left < 0) return { text: 'Kopplingen har gått ut', color: 'var(--neg)', sub: `Samtycke gick ut ${a.consentUntil}` }
      if (left <= d.settings.consentReminder) return { text: `Samtycket löper ut om ${left} ${left === 1 ? 'dag' : 'dagar'}`, color: 'var(--warn)', sub: `Samtycke t.o.m. ${a.consentUntil}` }
      const day = a.updatedAt.slice(0, 10)
      return { text: day === today ? `Synkad i dag ${a.updatedAt.slice(11, 16)}` : `Synkad ${day}`, color: 'var(--pos)', sub: `Samtycke t.o.m. ${a.consentUntil}` }
    }
    if (a.kind === 'card' || a.kind === 'csv') {
      const imp = [...d.imports].reverse().find((i) => i.accountId === a.id)
      const prof = d.profiles.find((p) => p.accountId === a.id)
      return { text: `Importerad ${a.updatedAt.slice(0, 10)}`, color: 'var(--text2)', sub: imp ? `${imp.txIds.length} transaktioner i senaste filen` : prof?.lastRows ? `${prof.lastRows} transaktioner i senaste filen` : '' }
    }
    return { text: `Uppdaterat ${a.updatedAt.slice(0, 10)}`, color: 'var(--text2)', sub: 'Påminnelse varje månad' }
  }

  return (
    <>
      <Topbar title="Konton" />
      <main className="flex-1 overflow-auto px-7 pb-7 pt-5">
        <div className="flex max-w-[1040px] flex-col gap-5">
          <div className="flex items-end gap-4">
            <div className="flex-1">
              <div className="text-label text-text2">Saldo i konton</div>
              <div className="num text-[28px] font-semibold">{kr(total, { decimals: 2 })}</div>
            </div>
            <Button onClick={() => setManual('new')}>Lägg till manuellt konto</Button>
            <Button onClick={() => setFlow({ mode: 'csv', step: 'csv' })}>Importera från fil</Button>
            <Button variant="primary" onClick={() => setFlow({ mode: 'add', step: 'search' })}>
              + Lägg till bank
            </Button>
          </div>
          {groups.length === 0 && (
            <div className="card px-8 py-12 text-center text-text2">Inga konton än. Koppla en bank med BankID, lägg till ett manuellt konto eller läs in transaktioner från fil.</div>
          )}
          {groups.map((g) => (
            <section key={g.title} aria-label={g.title}>
              <div className="mb-2 flex items-baseline gap-2.5">
                <h2 className="m-0 text-[13px] font-semibold">{g.title}</h2>
                <span className="text-label text-text3">{g.sub}</span>
              </div>
              <div className="card overflow-hidden">
                {g.items.map((a) => {
                  const st = status(a)
                  const source = !holdsBalance(a)
                  const bal = source ? 0 : accountBalance(a, d.transactions)
                  const stats = source ? txStats(a.id) : null
                  const renew = a.kind === 'bank' && ((a.consentUntil && daysBetween(today, a.consentUntil) <= d.settings.consentReminder) || !!a.syncError)
                  return (
                    <div key={a.id} className="flex items-center gap-3.5 border-b border-line px-4 py-3 last:border-b-0">
                      <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-lg text-[11px] font-bold text-white" style={{ background: a.logoBg }}>
                        {a.logo}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="font-medium">{a.name}</div>
                        <div className="num text-label text-text3">{a.meta}</div>
                      </div>
                      <div className="w-[230px] text-label leading-[1.35]">
                        <div className="flex items-center gap-1.5" style={{ color: st.color }}>
                          <span aria-hidden="true" className="h-[7px] w-[7px] rounded-full" style={{ background: st.color }} />
                          {st.text}
                        </div>
                        <div className="num text-text3">{st.sub}</div>
                      </div>
                      {stats ? (
                        <div className="num w-[190px] whitespace-nowrap text-right text-label leading-[1.35]">
                          <div className="text-[13px] font-medium">{formatNumber(stats.n)} transaktioner</div>
                          <div className="text-text3">{stats.n ? `${stats.first} – ${stats.last}` : 'Inget inläst än'}</div>
                        </div>
                      ) : (
                        <div className="num w-[150px] text-right text-[14px] font-semibold" style={{ color: bal < 0 ? 'var(--neg)' : 'var(--text)' }}>
                          {kr(bal, { decimals: 2 })}
                        </div>
                      )}
                      <div className="w-[130px] text-right">
                        {renew ? (
                          <Button variant="primary" onClick={() => setFlow({ mode: 'renew', step: 'confirm', bank: a.bank, renewId: a.id })}>
                            Förnya
                          </Button>
                        ) : a.kind === 'bank' ? (
                          <Button disabled={!!syncing} onClick={() => sync().then((r) => (r ? reportSync(r) : toastOk(`${a.bank} är synkad`)))}>
                            {syncing ? 'Synkar…' : 'Synka nu'}
                          </Button>
                        ) : a.kind === 'manual' ? (
                          <Button onClick={() => setManual(a)}>Uppdatera saldo</Button>
                        ) : (
                          <Button onClick={() => nav(`/import?konto=${a.id}`)}>Importera fil</Button>
                        )}
                      </div>
                      <Button variant="ghost" aria-label={source ? `Ta bort importkällan ${a.name}` : `Ta bort kontot ${a.name}`} title={source ? 'Ta bort importkälla' : 'Ta bort konto'} className="w-7 justify-center p-0 text-text3 hover:text-neg" onClick={() => setDel(a)}>
                        <Icon name="close" size={14} />
                      </Button>
                    </div>
                  )
                })}
              </div>
            </section>
          ))}
          <p className="m-0 text-small text-text3">
            Bankdata hämtas via Enable Banking (PSD2) med ditt samtycke, som gäller i högst 180 dagar. Importkällor, som Amex, läser bara in transaktioner från CSV-, Excel- eller PDF-filer. Deras köp räknas i utgifterna, men de har inget saldo och påverkar inte saldot eller nettoförmögenheten.{' '}
            {!d.settings.key && (
              <>
                Bankkoppling kräver en Enable Banking-nyckel: <Link to="/installningar">importera nyckel</Link>.
              </>
            )}
          </p>
        </div>
      </main>

      {flow && <BankFlowDialog flow={flow} setFlow={setFlow} onAdd={addBank} onRenew={renewBank} />}
      {del && <DeleteAccountDialog account={del} onClose={() => setDel(null)} />}
      {manual && <ManualDialog account={manual === 'new' ? null : manual} onClose={() => setManual(null)} />}
    </>
  )

  function addBank(bank: string) {
    const b = BANKS.find((x) => x[0] === bank)!
    update((x) => {
      x.accounts.push({
        id: uid('a'),
        name: `${bank} Privatkonto`,
        bank,
        logo: b[1],
        logoBg: b[2],
        kind: 'bank',
        meta: 'Hämtar historik…',
        openingBalance: 0,
        updatedAt: `${today}T${new Date().toTimeString().slice(0, 5)}`,
        consentUntil: addDays(today, 180)
      })
    }, 'ny bankkoppling')
  }

  function renewBank(id: string) {
    update((x) => {
      const a = x.accounts.find((y) => y.id === id)
      // Samma samtycke gäller alla konton hos banken.
      x.accounts.filter((y) => y.bank === a?.bank && y.kind === 'bank').forEach((y) => {
        y.consentUntil = addDays(today, 180)
        y.updatedAt = `${today}T${new Date().toTimeString().slice(0, 5)}`
      })
    }, 'förnyad bankkoppling')
  }
}

function BankFlowDialog({ flow, setFlow, onAdd, onRenew }: { flow: NonNullable<Flow>; setFlow: (f: Flow) => void; onAdd: (bank: string) => void; onRenew: (id: string) => void }) {
  const d = useData()
  const nav = useNavigate()
  const [q, setQ] = useState('')
  const [csvName, setCsvName] = useState('')
  const [csvBank, setCsvBank] = useState('Swedbank')
  const today = isoDate(new Date())
  const renew = flow.mode === 'renew'
  const close = () => setFlow(null)
  const connected = new Set(d.accounts.filter((a) => a.kind === 'bank').map((a) => a.bank))
  const title = renew ? 'Förnya bankkoppling' : flow.mode === 'csv' ? 'Ny importkälla' : 'Lägg till bank'
  // Riktig koppling via Enable Banking i Mac-appen. Exempelkonton och webbläsarläget simuleras.
  const renewAcc = renew ? d.accounts.find((a) => a.id === flow.renewId) : undefined
  const live = !!window.saldo && (!renew || !!renewAcc?.eb)
  const ready = ebReady(d)
  const update = useStore((st) => st.update)
  const [banks, setBanks] = useState<EbBank[] | null>(null)
  const [banksErr, setBanksErr] = useState<string | null>(null)
  const [picked, setPicked] = useState<EbBank | null>(null)
  const [progress, setProgress] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [result, setResult] = useState<{ accounts: number; added: number; errors: string[]; renewed: number } | null>(null)
  const started = useRef(false)

  useEffect(() => {
    if (!live || !ready || banks) return
    window.saldo!.eb.banks(d.settings.key!.appId, 'SE').then((r) => (r.ok ? setBanks(r.data.sort((a, b) => a.name.localeCompare(b.name, 'sv'))) : setBanksErr(r.error)))
  }, [live, ready, banks, d.settings.key])

  // Starta inloggningen när BankID-steget visas.
  useEffect(() => {
    if (!live || !ready || flow.step !== 'bankid' || started.current) return
    started.current = true
    setErr(null)
    const bank = picked ?? banks?.find((b) => b.name === flow.bank) ?? { name: flow.bank ?? renewAcc?.eb?.aspsp ?? '', country: renewAcc?.eb?.country ?? 'SE' }
    connectBank(() => useStore.getState().data!, update, bank, setProgress).then((r) => {
      started.current = false
      if (!r.ok) {
        setErr(r.cancelled ? 'Inloggningen avbröts. Starta igen när du är redo.' : r.error)
        return
      }
      setResult({ ...r.summary, renewed: r.renewed })
      setFlow({ ...flow, step: 'done' })
    })
  }, [flow, live, ready, picked, banks, renewAcc, update, setFlow])

  if (live && !ready && flow.mode !== 'csv')
    return (
      <Dialog open onClose={close} title={<span className="block border-b border-line px-5 py-4">{title}</span>} width={460} padded={false}>
        <div className="flex flex-col gap-3 p-5">
          <p className="m-0">Bankkoppling kräver att Enable Banking är inställt: importera nyckelfilen och testa anslutningen under Inställningar.</p>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setFlow({ mode: 'csv', step: 'csv' })}>Ladda upp CSV i stället</Button>
            <Button variant="primary" onClick={() => (close(), nav('/installningar'))}>
              Till Inställningar
            </Button>
          </div>
        </div>
      </Dialog>
    )

  const bankList: [string, string, string, EbBank | null][] = live
    ? (banks ?? []).map((b) => [b.name, ...(BANK_STYLE[b.name] ?? [b.name.slice(0, 2).toUpperCase(), '#7A8691']), b] as [string, string, string, EbBank])
    : BANKS.map((b) => [b[0], b[1], b[2], null])
  const days = live ? consentDays(picked ?? banks?.find((b) => b.name === (flow.bank ?? renewAcc?.eb?.aspsp))) : 180

  return (
    <Dialog open onClose={close} title={<span className="block border-b border-line px-5 py-4">{title}</span>} width={460} padded={false}>
      {flow.step === 'search' && (
        <div className="px-5 pb-5 pt-4">
          <label className="flex">
            <span className="sr-only">Sök bank</span>
            <input className="f h-[34px] w-full text-[14px]" type="search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Sök bank" />
          </label>
          <div className="mt-2.5 max-h-[300px] overflow-auto">
            {live && !banks && !banksErr && <div className="px-2.5 py-3"><Waiting>Hämtar banker från Enable Banking…</Waiting></div>}
            {banksErr && <div className="rounded-md bg-neg-soft px-3 py-2 text-[12.5px]">Kunde inte hämta banker: {banksErr}</div>}
            {bankList.filter((b) => b[0].toLowerCase().includes(q.toLowerCase())).map(([n, ab, bg, eb]) => (
              <button key={n} type="button" onClick={() => (setPicked(eb), setFlow({ ...flow, step: 'confirm', bank: n }))} className="flex h-10 w-full cursor-pointer items-center gap-2.5 rounded-md border-0 bg-transparent px-2.5 text-left text-text hover:bg-surface2">
                <span aria-hidden="true" className="flex h-[26px] w-[26px] items-center justify-center rounded-md text-[10px] font-bold text-white" style={{ background: bg }}>
                  {ab}
                </span>
                <span className="flex-1">{n}</span>
                <span className="text-small text-text3">{connected.has(n) ? 'Ansluten' : ''}</span>
              </button>
            ))}
          </div>
          <div className="mt-3 flex items-center gap-2.5 border-t border-line pt-3 text-[12.5px]">
            <span className="flex-1 text-text2">Kan eller vill du inte koppla banken?</span>
            <Button onClick={() => setFlow({ mode: 'csv', step: 'csv' })}>Ladda upp CSV i stället</Button>
          </div>
        </div>
      )}
      {flow.step === 'csv' && (
        <div className="flex flex-col gap-3 px-5 pb-5 pt-4">
          <p className="m-0 text-[12.5px] text-text2">En importkälla läser in transaktioner från CSV-, Excel- eller PDF-filer, till exempel från ett kreditkort. Den har inget saldo och räknas inte in i förmögenheten. Ingen bankkoppling behövs.</p>
          <Field label="Bank eller kortutgivare">
            <select className="f h-[30px]" value={csvBank} onChange={(e) => setCsvBank(e.target.value)}>
              {BANKS.map((b) => (
                <option key={b[0]}>{b[0]}</option>
              ))}
              <option>Annan bank</option>
            </select>
          </Field>
          <Field label="Namn">
            <input className="f h-[30px]" autoFocus value={csvName} onChange={(e) => setCsvName(e.target.value)} placeholder="T.ex. Amex eller Northmill" />
          </Field>
          <label className="flex items-center gap-2 text-[12.5px]">
            <input type="checkbox" defaultChecked /> Påminn mig att ladda upp ny fil varje månad
          </label>
          <div className="flex justify-end gap-2">
            <Button onClick={close}>Avbryt</Button>
            <Button
              variant="primary"
              disabled={!csvName.trim()}
              onClick={() => {
                const id = uid('a')
                const b = BANKS.find((x) => x[0] === csvBank)
                useStore.getState().update((x) => {
                  x.accounts.push({ id, name: csvName.trim(), bank: csvBank, logo: b?.[1] ?? csvBank.slice(0, 2).toUpperCase(), logoBg: b?.[2] ?? '#7A8691', kind: 'csv', meta: 'Filimport', openingBalance: 0, updatedAt: `${today}T00:00` })
                }, 'ny importkälla')
                close()
                nav(`/import?konto=${id}`)
              }}
            >
              Fortsätt till import
            </Button>
          </div>
        </div>
      )}
      {flow.step === 'confirm' && (
        <div className="p-5">
          <p className="mb-3 mt-0">
            Du skickas till <strong>{flow.bank}</strong> för att {renew ? 'förnya samtycket så att' : 'godkänna att'} Saldo får läsa saldo och transaktioner.
          </p>
          <ul className="mb-4 mt-0 pl-[18px] text-[12.5px] leading-[1.7] text-text2">
            <li>Endast läsrätt. Saldo kan inte flytta pengar.</li>
            <li>Samtycket gäller i {days} dagar, sedan förnyar du med BankID.</li>
            {!renew && <li>Upp till 24 månaders historik hämtas första gången.</li>}
          </ul>
          <div className="flex justify-end gap-2">
            <Button onClick={() => (renew ? close() : setFlow({ ...flow, step: 'search' }))}>{renew ? 'Avbryt' : 'Tillbaka'}</Button>
            <Button variant="primary" autoFocus onClick={() => setFlow({ ...flow, step: 'bankid' })}>
              Starta inloggning med BankID
            </Button>
          </div>
        </div>
      )}
      {flow.step === 'bankid' && live && (
        <div className="flex flex-col gap-3 p-5">
          {err ? (
            <>
              <div className="rounded-lg bg-neg-soft px-3 py-2.5 text-[12.5px]">
                <strong className="font-semibold">Kopplingen gick inte hela vägen.</strong> {err}
              </div>
              <div className="flex justify-end gap-2">
                <Button onClick={close}>Avbryt</Button>
                <Button variant="primary" onClick={() => (setErr(null), setFlow({ ...flow, step: 'confirm' }))}>
                  Försök igen
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="font-semibold">Logga in hos {flow.bank ?? renewAcc?.bank} i fönstret som öppnades</div>
              <p className="m-0 text-[12.5px] text-text2">Välj BankID på bankens sida och skanna QR-koden med BankID-appen, eller öppna BankID på den här datorn. Fönstret stängs automatiskt när banken är klar.</p>
              <Waiting>{progress || 'Startar inloggningen…'}</Waiting>
            </>
          )}
        </div>
      )}
      {flow.step === 'bankid' && !live && (
        <div className="flex items-center gap-5 p-5">
          <BankIdQr />
          <div className="flex-1">
            <div className="font-semibold">Öppna BankID-appen och skanna koden</div>
            <p className="mb-3 mt-1.5 text-[12.5px] text-text2">Har du BankID på den här datorn? Öppna BankID-appen där i stället.</p>
            <Waiting>Väntar på BankID…</Waiting>
            <div className="mt-3.5 flex gap-2">
              <Button
                onClick={() => {
                  if (renew && flow.renewId) onRenew(flow.renewId)
                  else if (flow.bank) onAdd(flow.bank)
                  setFlow({ ...flow, step: 'done' })
                }}
              >
                Simulera godkänt
              </Button>
              <Button variant="ghost" onClick={close}>
                Avbryt
              </Button>
            </div>
          </div>
        </div>
      )}
      {flow.step === 'done' && (
        <div className="px-5 py-6 text-center">
          <SuccessMark />
          <div className="mt-2.5 font-semibold">{renew ? `${flow.bank} är förnyad` : `${flow.bank} är ansluten`}</div>
          <p className="num mb-4 mt-1 text-[12.5px] text-text2">
            {result
              ? `${result.accounts} ${result.accounts === 1 ? 'konto' : 'konton'} · ${result.added} nya transaktioner hämtade${renew ? ` · samtycket gäller till ${useStore.getState().data?.accounts.find((a) => a.id === flow.renewId)?.consentUntil ?? ''}` : ''}.`
              : renew
                ? `Samtycket gäller nu till ${addDays(today, 180)}.`
                : 'Kontot är tillagt. Historik hämtas i bakgrunden, ca 1 minut.'}
          </p>
          {result && result.errors.length > 0 && <p className="mb-4 mt-0 rounded-md bg-warn-soft px-3 py-2 text-left text-[12.5px]">{result.errors.join(' · ')}</p>}
          <Button
            variant="primary"
            autoFocus
            onClick={() => {
              close()
              toastUndo(renew ? `Bankkopplingen till ${flow.bank} är förnyad` : `${flow.bank} är ansluten`)
            }}
          >
            Klar
          </Button>
        </div>
      )}
    </Dialog>
  )
}

function ManualDialog({ account, onClose }: { account: Account | null; onClose: () => void }) {
  const update = useStore((s) => s.update)
  const [name, setName] = useState(account?.name ?? '')
  const [bal, setBal] = useState(account ? formatNumber(account.manualBalance ?? 0, 2) : '')
  const v = parseAmount(bal)
  const today = isoDate(new Date())
  return (
    <Dialog open onClose={onClose} title={account ? `Uppdatera saldo · ${account.name}` : 'Nytt manuellt konto'} width={400}>
      <form
        className="mt-3 flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (v === null || !name.trim()) return
          update((x) => {
            if (account) {
              const a = x.accounts.find((y) => y.id === account.id)!
              a.manualBalance = v
              a.updatedAt = `${today}T${new Date().toTimeString().slice(0, 5)}`
            } else {
              x.accounts.push({ id: uid('a'), name: name.trim(), bank: '', logo: name.trim().slice(0, 2).toUpperCase(), logoBg: '#7A8691', kind: 'manual', meta: 'Manuellt konto', openingBalance: 0, manualBalance: v, updatedAt: `${today}T${new Date().toTimeString().slice(0, 5)}` })
            }
          }, account ? 'saldouppdatering' : 'nytt konto')
          toastUndo(account ? 'Saldot är uppdaterat' : `Kontot ”${name.trim()}” är tillagt`)
          onClose()
        }}
      >
        {!account && (
          <Field label="Kontonamn">
            <input className="f h-[30px]" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="T.ex. Ikano Sparkonto" />
          </Field>
        )}
        <Field label="Saldo i dag">
          <input className="f num h-[30px] text-right" autoFocus={!!account} value={bal} onChange={(e) => setBal(e.target.value)} placeholder="0,00" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Avbryt</Button>
          <Button variant="primary" type="submit" disabled={v === null || !name.trim()}>
            Spara
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

function DeleteAccountDialog({ account, onClose }: { account: Account; onClose: () => void }) {
  const d = useData()
  const update = useStore((s) => s.update)
  const { kr } = useMoney()
  const [busy, setBusy] = useState(false)
  const f = accountFootprint(d, account.id)
  const source = !holdsBalance(account)
  const bal = source ? 0 : accountBalance(account, d.transactions)
  const parts = [
    f.transactions ? `${formatNumber(f.transactions)} transaktioner` : null,
    f.imports ? `${f.imports} ${f.imports === 1 ? 'import' : 'importer'}` : null,
    f.rules ? `${f.rules} ${f.rules === 1 ? 'regel som gäller kontot' : 'regler som gäller kontot'}` : null,
    f.profiles ? `${f.profiles} ${f.profiles === 1 ? 'importprofil' : 'importprofiler'}` : null
  ].filter(Boolean)
  return (
    <Dialog open onClose={onClose} title={`Ta bort ${account.name}?`} width={440}>
      <p className="mb-2 mt-2 text-text2">
        {source ? 'Importkällan' : 'Kontot'}{bal ? ` (saldo ${kr(bal, { decimals: 2 })})` : ''} tas bort från Saldo{parts.length ? ' tillsammans med ' + parts.join(', ').replace(/, ([^,]*)$/, ' och $1') : ''}. {source ? 'Översikt och analys räknas om utan dess transaktioner.' : 'Översikt, analys och nettoförmögenhet räknas om utan kontot.'}
      </p>
      {account.eb && <p className="mb-2 mt-0 text-[12.5px] text-text2">Bankkopplingen avslutas också hos Enable Banking. Vill du ha kontot tillbaka kopplar du banken igen med BankID.</p>}
      <p className="mb-[18px] mt-0 text-[12.5px] text-text3">Ångra med ⌘Z direkt efteråt{account.eb ? ' (då behöver kopplingen förnyas)' : ''}.</p>
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>Avbryt</Button>
        <Button
          variant="danger"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            let sid: string | null = null
            update((x) => void (sid = removeAccount(x, account.id).sessionId), `borttaget konto ${account.name}`)
            const appId = d.settings.key?.appId
            if (sid && appId && window.saldo) await window.saldo.eb.deleteSession(appId, sid).catch(() => undefined)
            onClose()
            toastUndo(`${account.name} togs bort${f.transactions ? ` · ${formatNumber(f.transactions)} transaktioner` : ''}`)
          }}
        >
          {source ? 'Ta bort importkälla' : 'Ta bort konto'}
        </Button>
      </div>
    </Dialog>
  )
}
