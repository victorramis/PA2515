import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Topbar } from '@/components/layout/Topbar'
import { Dialog } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Button, Segmented, SuccessMark } from '@/components/ui/primitives'
import { toastOk, toastUndo } from '@/components/ui/toast'
import { exampleAmexFile } from '@/data/example-files'
import { removeTransactions } from '@/lib/actions'
import { autoCategorize, needsReview } from '@/lib/categorize'
import { formatNumber, isoDate, isoDateTime } from '@/lib/format'
import { useCats, useMoney } from '@/lib/hooks'
import { entries, entriesAsTx, SHARED_ACCOUNT, whoName, type Who } from '@/lib/household'
import { isHouseholdWorkbook, parseHouseholdWorkbook } from '@/lib/household-excel'
import { readSheets } from '@/lib/sheets'
import { buildPreview, detect, mappingFromColumns, matchProfile, parseFile, profileMapping, ROLES, type ColumnGuess, type ColumnRole, type ParsedFile } from '@/lib/importer'
import { openingFrom, parsePdfStatement, type PdfStatement } from '@/lib/pdf-statement'
import type { ImportProfile, Transaction } from '@/lib/types'
import { uid } from '@/lib/utils'
import { useData, useStore } from '@/store'
import { ExcelImportDialog, type PendingExcel } from '@/pages/GemensamtExcel'

type Target = 'private' | 'shared'
type Stage = { s: 'drop' } | { s: 'error'; name: string; msg: string } | { s: 'preview' } | { s: 'done'; importId: string }

export function Import() {
  const d = useData()
  const update = useStore((s) => s.update)
  const { kr } = useMoney()
  const [sp, setSp] = useSearchParams()
  const [stage, setStage] = useState<Stage>({ s: 'drop' })
  const [file, setFile] = useState<ParsedFile | null>(null)
  const [cols, setCols] = useState<ColumnGuess[]>([])
  const [signPlus, setSignPlus] = useState(false)
  const [signReason, setSignReason] = useState('')
  const [dateOrder, setDateOrder] = useState<'dmy' | 'mdy' | undefined>(undefined)
  const [dateReason, setDateReason] = useState('')
  const [accountId, setAccountId] = useState('')
  const [profile, setProfile] = useState<ImportProfile | null>(null)
  const [saveProfile, setSaveProfile] = useState(true)
  const [dragOver, setDragOver] = useState(false)
  const [undoId, setUndoId] = useState<string | null>(null)
  const [pdf, setPdf] = useState<PdfStatement | null>(null)
  const [reading, setReading] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const presetAccount = useRef<string | null>(null)
  const c = useCats()
  const hh = d.household
  // Med låsta privata delar går det bara att läsa in till den gemensamma ekonomin.
  const privateLocked = useStore((s) => s.privateLocked)
  const profiles = privateLocked ? d.profiles.filter((p) => p.sharedPayer) : d.profiles
  const [target, setTarget] = useState<Target>(hh && (privateLocked || sp.get('till') === 'gemensamt') ? 'shared' : 'private')
  const [payer, setPayer] = useState<Who>('partner')
  // Gemensamt: vilka rader (index i filen) som ska med.
  const [picked, setPicked] = useState<Set<number>>(new Set())
  // Ett Excel-underlag för gemensam ekonomi (översiktsblad + månadsblad), inte ett kontoutdrag.
  const [excel, setExcel] = useState<PendingExcel | null>(null)

  useEffect(() => {
    if (sp.get('konto') || sp.get('till')) {
      presetAccount.current = sp.get('konto')
      setSp({}, { replace: true })
    }
  }, [sp, setSp])

  const load = async (name: string, data: ArrayBuffer) => {
    try {
      let p: ParsedFile
      let st: PdfStatement | null = null
      // Excel läses isolerat i en Worker (se lib/sheets.ts).
      const sheets = /\.(xlsx|xls|xlsm)$/i.test(name) ? await readSheets(data) : undefined
      if (sheets && isHouseholdWorkbook(data, sheets)) {
        setExcel({ fileName: name, x: parseHouseholdWorkbook(data, sheets) })
        return
      }
      if (/\.pdf$/i.test(name)) {
        setReading(name)
        st = await parsePdfStatement(name, data).finally(() => setReading(null))
        p = st.file
      } else p = parseFile(name, data, sheets)
      if (!p.rows.length) throw new Error(`”${name}” innehåller inga transaktionsrader.`)
      const det = detect(p)
      // PDF-utdrag har samma rubriker hos alla banker: matcha på kontonumret i stället.
      const pdfAcct = st?.accountNo ? d.accounts.find((a) => a.meta.includes(st!.accountNo!)) : undefined
      const prof = st ? (pdfAcct && !privateLocked ? d.profiles.find((x) => x.format === 'pdf' && x.accountId === pdfAcct.id) ?? null : null) : matchProfile(p, profiles)
      setPdf(st)
      let c = det.columns
      if (prof) {
        // Sparad profil vinner över gissningen.
        const m = profileMapping(p, prof)
        c = c.map((x) => ({ ...x, role: (x.index === m.date ? 'Datum' : x.index === m.description ? 'Beskrivning' : x.index === m.amount ? 'Belopp' : x.index === m.balance ? 'Saldo' : 'Ignorera') as ColumnRole }))
      }
      setFile(p)
      setCols(c)
      setProfile(prof)
      setSignPlus(prof ? prof.signPlus : det.signPlus)
      // Datumordning: säker gissning från filen vinner, annars profilens val.
      const dOrder = det.mapping.dateOrder ? (det.dateSure ? det.mapping.dateOrder : prof?.mapping.dateOrder ?? det.mapping.dateOrder) : undefined
      setDateOrder(dOrder)
      setDateReason(dOrder && !det.dateSure && prof?.mapping.dateOrder ? `Profilen ”${prof.name}” säger ${dOrder === 'mdy' ? 'månad/dag/år' : 'dag/månad/år'}.` : det.dateReason)
      setSignReason(prof ? `Profilen ”${prof.name}” säger att köp är ${prof.signPlus ? 'plus' : 'minus'}. ${det.signReason}` : det.signReason)
      setAccountId(presetAccount.current ?? (prof?.sharedPayer ? null : prof?.accountId) ?? pdfAcct?.id ?? '__new')
      // En profil för den gemensamma ekonomin (t.ex. sambons kort) väljer gemensamt och vem som betalat.
      if (hh && (privateLocked || target === 'shared' || prof?.sharedPayer)) {
        setTarget('shared')
        setPayer(prof?.sharedPayer ?? 'partner')
      } else setTarget('private')
      setPicked(new Set())
      setStage({ s: 'preview' })
    } catch (e) {
      setStage({ s: 'error', name, msg: (e as Error).message })
    }
  }

  const pick = async () => {
    if (window.saldo) {
      const f = await window.saldo.pickFile(['csv', 'xlsx', 'xls', 'txt', 'pdf'])
      if (f) load(f.name, f.data)
    } else inputRef.current?.click()
  }

  const mapping = useMemo(() => ({ ...mappingFromColumns(cols), ...(dateOrder ? { dateOrder } : {}) }), [cols, dateOrder])
  const shared = target === 'shared' && !!hh
  const sharedTx = useMemo(() => (shared ? entriesAsTx(entries(d, c)) : []), [shared, d, c])
  const preview = useMemo(
    () => (file && (shared || accountId) ? (shared ? buildPreview(file, mapping, signPlus, SHARED_ACCOUNT, sharedTx) : buildPreview(file, mapping, signPlus, accountId, d.transactions)) : null),
    [file, mapping, signPlus, accountId, d.transactions, shared, sharedTx]
  )
  // Förval för gemensamt: köp i kategorier som delas automatiskt (samma regler som för dina transaktioner).
  const sharedRows = useMemo(() => {
    if (!shared || !preview || !hh) return []
    const cats = new Set(hh.autoCats)
    return preview.rows
      .map((r, i) => ({ r, i }))
      .filter(({ r }) => r.valid && !r.duplicate)
      .map(({ r, i }) => {
        const a = autoCategorize({ description: tidy(r.description), raw: r.description, accountId: '', amount: r.amount }, d)
        const inCat = !!a.categoryId && (cats.has(a.categoryId) || cats.has(c.main(a.categoryId)?.id ?? ''))
        return { i, r, categoryId: a.categoryId, suggested: r.amount < 0 && inCat }
      })
  }, [shared, preview, hh, d, c])
  const pickKey = sharedRows.map((x) => x.i).join(',')
  useEffect(() => {
    if (shared) setPicked(new Set(sharedRows.filter((x) => x.suggested).map((x) => x.i)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared, pickKey])
  const mappingOk = mapping.date >= 0 && mapping.amount >= 0 && mapping.description >= 0

  const doImport = () => {
    if (!file || !preview) return
    const importId = uid('imp')
    if (shared) {
      update((x) => {
        const g = x.household!
        const ids: string[] = []
        sharedRows.filter((row) => picked.has(row.i)).forEach(({ r, categoryId }) => {
          const id = uid('g')
          g.items.push({ id, date: r.date, description: tidy(r.description), amount: Math.round(r.amount * 100) / 100, paidBy: payer, split: 'inkomst', categoryId, importId })
          ids.push(id)
        })
        g.imports.push({ id: importId, fileName: file.fileName, at: isoDateTime(new Date()), paidBy: payer, itemIds: ids, duplicates: preview.dupCount })
        if (saveProfile) {
          const headerMatch = [mapping.date, mapping.description, mapping.amount].map((i) => file.headers[i])
          // En privat profil (ett av dina konton) blir aldrig en gemensam, och tvärtom.
          const existing = profile ? x.profiles.find((p) => p.id === profile.id && p.sharedPayer) : null
          const next: ImportProfile = { id: existing?.id ?? uid('p'), name: existing?.name ?? `${whoName(g, payer)} · ${file.fileName.replace(/\.[^.]+$/, '')}`, format: file.kind, delimiter: file.delimiter, signPlus, accountId: '', headerMatch, mapping, lastUsed: isoDate(new Date()), lastRows: ids.length, sharedPayer: payer }
          if (existing) Object.assign(existing, next)
          else x.profiles.push(next)
        }
      }, `gemensam import av ${file.fileName}`)
      setStage({ s: 'done', importId })
      return
    }
    update((x) => {
      let acct = accountId
      if (acct === '__new') {
        acct = uid('a')
        const base = file.fileName.replace(/\.[^.]+$/, '')
        if (pdf) {
          // Kontot får bankens namn, kontonumret och ingående saldo från utdraget.
          const bank = pdf.bank.replace(/\s+(AB|ASA|plc)$/i, '')
          x.accounts.push({ id: acct, name: bank ? `${bank}${pdf.accountNo ? ' ' + pdf.accountNo.slice(-4) : ''}` : base, bank: pdf.bank, logo: (bank || base).slice(0, 2).toUpperCase(), logoBg: '#7A8691', kind: 'csv', meta: `PDF-import${pdf.accountNo ? ' · ' + pdf.accountNo : ''}`, openingBalance: openingFrom(pdf) ?? 0, updatedAt: '' })
        } else x.accounts.push({ id: acct, name: base.replace(/[-_]/g, ' ').replace(/^./, (ch) => ch.toUpperCase()), bank: '', logo: base.slice(0, 2).toUpperCase(), logoBg: '#7A8691', kind: 'csv', meta: 'CSV-import', openingBalance: 0, updatedAt: '' })
      }
      const ids: string[] = []
      preview.rows.filter((r) => r.valid && !r.duplicate).forEach((r) => {
        const base = { id: uid('t'), date: r.date, description: tidy(r.description), raw: r.description, accountId: acct, amount: Math.round(r.amount * 100) / 100 }
        const a = autoCategorize(base, x)
        x.transactions.push({ ...base, categoryId: a.categoryId, source: a.source, ruleId: a.ruleId, aiConfidence: a.aiConfidence, suggestions: a.suggestions, importId } as Transaction)
        ids.push(base.id)
      })
      x.imports.push({ id: importId, fileName: file.fileName, accountId: acct, at: isoDateTime(new Date()), txIds: ids, duplicates: preview.dupCount })
      const ac = x.accounts.find((y) => y.id === acct)!
      ac.updatedAt = `${isoDate(new Date())}T${new Date().toTimeString().slice(0, 5)}`
      if (saveProfile) {
        const headerMatch = [mapping.date, mapping.description, mapping.amount].map((i) => file.headers[i])
        const existing = profile ? x.profiles.find((p) => p.id === profile.id && !p.sharedPayer) : null
        const next: ImportProfile = { id: existing?.id ?? uid('p'), name: existing?.name ?? (ac.name.startsWith('American Express') ? 'Amex' : ac.name), format: file.kind, delimiter: file.delimiter, signPlus, accountId: acct, headerMatch, mapping, lastUsed: isoDate(new Date()), lastRows: ids.length, sharedPayer: undefined }
        if (existing) Object.assign(existing, next)
        else x.profiles.push(next)
        if (!ac.profileId) ac.profileId = next.id
      }
    }, `import av ${file.fileName}`)
    setStage({ s: 'done', importId })
  }

  const reset = () => {
    setFile(null)
    setPdf(null)
    setStage({ s: 'drop' })
  }

  const rec = stage.s === 'done' ? d.imports.find((i) => i.id === stage.importId) : null
  const recTx = rec ? d.transactions.filter((t) => t.importId === rec.id) : []
  const srec = stage.s === 'done' ? hh?.imports.find((i) => i.id === stage.importId) ?? null : null
  const sdel = undoId ? hh?.imports.find((i) => i.id === undoId) ?? null : null
  const history = [
    ...(privateLocked ? [] : d.imports).map((i) => ({ id: i.id, fileName: i.fileName, at: i.at, n: i.txIds.length, where: d.accounts.find((a) => a.id === i.accountId)?.name ?? 'Borttaget konto' })),
    ...(hh?.imports ?? []).map((i) => ({ id: i.id, fileName: i.fileName, at: i.at, n: i.itemIds.length, where: i.paidBy ? `Gemensamt · betalat av ${whoName(hh!, i.paidBy)}` : 'Gemensamt · Excel-underlag' }))
  ].sort((a, b) => (a.at < b.at ? 1 : -1))
  const del = undoId ? d.imports.find((i) => i.id === undoId) ?? null : null
  const delTx = del ? d.transactions.filter((t) => del.txIds.includes(t.id)) : []

  return (
    <>
      <Topbar title="Import" />
      <main
        className="flex-1 overflow-auto px-7 pb-7 pt-5"
        onDragOver={(e) => {
          e.preventDefault()
          setDragOver(true)
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={async (e) => {
          e.preventDefault()
          setDragOver(false)
          const f = e.dataTransfer.files[0]
          if (f) load(f.name, await f.arrayBuffer())
        }}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".csv,.xlsx,.xls,.txt,.pdf"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            if (f) load(f.name, await f.arrayBuffer())
            e.target.value = ''
          }}
        />
        {stage.s === 'drop' && (
          <div className="mx-auto flex max-w-[880px] flex-col gap-5">
            {hh && target === 'shared' && (
              <div className="flex items-center gap-3 rounded-lg border border-line bg-accent-soft px-4 py-2.5 text-[12.5px]">
                <Icon name="people" size={16} />
                <span className="flex-1">
                  <strong className="font-semibold">Läser in till den gemensamma ekonomin.</strong> Du väljer vem som betalat och vilka rader som är gemensamma innan något läses in. Inget hamnar bland dina privata transaktioner. Ett Excel-underlag med översiktsblad och månadsblad känns igen och läses in månad för månad.
                </span>
                {!privateLocked && <Button onClick={() => setTarget('private')}>Till min ekonomi i stället</Button>}
              </div>
            )}
            <button
              type="button"
              onClick={pick}
              className="flex h-[280px] cursor-pointer flex-col items-center justify-center gap-2.5 rounded-[14px] border-2 border-dashed text-center text-text"
              style={{ borderColor: dragOver ? 'var(--accent)' : 'var(--line)', background: dragOver ? 'var(--accentSoft)' : 'var(--surface)' }}
            >
              <span className="text-accent">
                <Icon name="drop" size={34} stroke={1.6} />
              </span>
              <span className="text-[16px] font-semibold">{reading ? `Läser ${reading}…` : 'Dra in en CSV-, Excel- eller PDF-fil hit'}</span>
              <span className="text-text2">
                eller <span className="text-accent">välj fil</span> · .csv, .xlsx, .xls, .pdf (kontoutdrag)
              </span>
            </button>
            {!privateLocked && <div className="card flex items-center gap-3.5 px-4 py-3.5">
              <div className="flex-1">
                <div className="font-semibold">Utan bankkoppling?</div>
                <div className="text-[12.5px] text-text2">Exportera kontoutdrag som CSV, Excel eller PDF från internetbanken och ladda upp dem här. Filer utan bankkoppling blir importkällor: transaktionerna räknas i inkomster och utgifter, men de får inget saldo. Dubbletter hoppas över.</div>
              </div>
              <Button
                onClick={() => {
                  const f = exampleAmexFile()
                  load(f.name, f.data)
                }}
              >
                Prova med exempelfil
              </Button>
            </div>}
            {history.length > 0 && (
              <section aria-label="Tidigare importer">
                <h2 className="mb-2 mt-0 text-[13px] font-semibold">Tidigare importer</h2>
                <div className="card divide-y divide-line">
                  {history.map((i) => (
                    <div key={i.id} className="flex items-center gap-3 px-4 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{i.fileName}</div>
                        <div className="num text-label text-text2">
                          {i.at.replace('T', ' ').slice(0, 16)} · {i.where} · {formatNumber(i.n)} {i.where.startsWith('Gemensamt') ? 'poster' : 'transaktioner'}
                        </div>
                      </div>
                      <Button className="text-neg" onClick={() => setUndoId(i.id)} aria-label={`Ta bort importen av ${i.fileName}`}>
                        Ta bort…
                      </Button>
                    </div>
                  ))}
                </div>
              </section>
            )}
            <section aria-label="Sparade importprofiler">
              <h2 className="mb-2 mt-0 text-[13px] font-semibold">Sparade importprofiler</h2>
              <div className="grid grid-cols-3 gap-3">
                {profiles.map((p) => (
                  <div key={p.id} className="card px-4 py-3.5">
                    <div className="flex items-center">
                      <div className="flex-1 font-semibold">{p.name}</div>
                      <button
                        type="button"
                        aria-label={`Ta bort profilen ${p.name}`}
                        className="cursor-pointer border-0 bg-transparent text-text3 hover:text-neg"
                        onClick={() => {
                          update((x) => void (x.profiles = x.profiles.filter((y) => y.id !== p.id)), 'borttagen profil')
                          toastOk(`Profilen ”${p.name}” togs bort`)
                        }}
                      >
                        <Icon name="close" size={13} />
                      </button>
                    </div>
                    <div className="mt-0.5 text-label text-text2">
                      {p.format === 'xlsx' ? 'Excel' : p.format === 'pdf' ? 'PDF' : `CSV ${p.delimiter ?? ''}`} · köp som {p.signPlus ? 'plus' : 'minus'} · {p.sharedPayer && hh ? `Gemensamt, betalat av ${whoName(hh, p.sharedPayer)}` : d.accounts.find((a) => a.id === p.accountId)?.name ?? 'Okänt konto'}
                    </div>
                    <div className="num mt-1.5 text-small text-text3">{p.lastUsed ? `Senast ${p.lastUsed} · ${p.lastRows ?? 0} rader` : 'Inte använd än'}</div>
                  </div>
                ))}
                <div className="flex items-center justify-center rounded-xl border border-dashed border-line px-4 py-3.5 text-text2">+ Ny profil sparas efter import</div>
              </div>
            </section>
          </div>
        )}

        {stage.s === 'error' && (
          <div className="card mx-auto mt-5 max-w-[520px] px-8 py-10 text-center">
            <h2 className="mb-1.5 mt-0 text-title2 font-semibold">Filen kunde inte läsas</h2>
            <p className="mb-4 mt-0 text-text2">{stage.msg}</p>
            <div className="flex justify-center gap-2">
              <Button variant="primary" onClick={pick}>
                Välj en annan fil
              </Button>
              <Button onClick={reset}>Tillbaka</Button>
            </div>
          </div>
        )}

        {stage.s === 'preview' && file && preview && (
          <div className="flex items-start gap-5">
            <div className="flex min-w-0 flex-1 flex-col gap-3.5">
              <div className="card flex items-center gap-3 px-4 py-3">
                <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-md text-[10px] font-bold text-white" style={{ background: file.kind === 'xlsx' ? '#1E7145' : file.kind === 'pdf' ? '#C4373A' : '#5B6BD6' }}>
                  {file.kind.toUpperCase()}
                </span>
                <div className="flex-1">
                  <div className="font-semibold">{file.fileName}</div>
                  <div className="num text-label text-text2">
                    {file.rows.length} rader{file.sheet ? ` · blad ”${file.sheet}”` : ''}
                    {file.delimiter ? ` · avgränsare ”${file.delimiter === '\t' ? 'tab' : file.delimiter}”` : ''}
                    {pdf ? ` · kontoutdrag${pdf.bank ? ` från ${pdf.bank}` : ''}${pdf.accountNo ? ` · konto ${pdf.accountNo}` : ''}` : ` · rubrikrad ${file.headerRow}`}
                  </div>
                </div>
                {pdf?.balanceCheck && (
                  <span
                    className={`chip border-transparent ${pdf.balanceCheck.ok === pdf.balanceCheck.of ? 'bg-pos-soft text-pos' : 'bg-warn-soft text-warn'}`}
                    title="Saldo på varje rad jämförs med föregående rads saldo plus beloppet. Stämmer allt är belopp och tecken rätt utlästa."
                  >
                    {pdf.balanceCheck.ok === pdf.balanceCheck.of ? `Saldot stämmer på alla ${pdf.balanceCheck.of + 1} rader` : `Saldot stämmer på ${pdf.balanceCheck.ok} av ${pdf.balanceCheck.of} rader – granska`}
                  </span>
                )}
                {profile && <span className="chip border-transparent bg-pos-soft text-pos">Matchar profil ”{profile.name}”</span>}
                <Button onClick={reset}>Byt fil</Button>
              </div>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
                {hh && !privateLocked && (
                  <div className="flex items-center gap-2 text-[12.5px] text-text2">
                    Läs in till
                    <Segmented label="Läs in till" value={target} onChange={setTarget} options={[{ value: 'private', label: 'Min ekonomi' }, { value: 'shared', label: 'Gemensam ekonomi' }]} />
                  </div>
                )}
                <label className="flex items-center gap-2 text-[12.5px] text-text2">
                  Importprofil
                  <select
                    className="f"
                    value={profile?.id ?? ''}
                    onChange={(e) => {
                      const p = profiles.find((x) => x.id === e.target.value) ?? null
                      setProfile(p)
                      if (p) {
                        setSignPlus(p.signPlus)
                        if (p.sharedPayer && hh) {
                          setTarget('shared')
                          setPayer(p.sharedPayer)
                        } else setAccountId(p.accountId)
                        if (dateOrder && p.mapping.dateOrder) setDateOrder(p.mapping.dateOrder)
                        const m = file ? profileMapping(file, p) : p.mapping
                        setCols((cs) => cs.map((x) => ({ ...x, role: (x.index === m.date ? 'Datum' : x.index === m.description ? 'Beskrivning' : x.index === m.amount ? 'Belopp' : x.index === m.balance ? 'Saldo' : 'Ignorera') as ColumnRole })))
                      }
                    }}
                  >
                    {profiles.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                    <option value="">Ingen profil</option>
                  </select>
                </label>
                {shared && hh ? (
                  <div className="flex items-center gap-2 text-[12.5px] text-text2">
                    Betalat av
                    <Segmented label="Betalat av" value={payer} onChange={setPayer} options={[{ value: 'me', label: hh.myName }, { value: 'partner', label: hh.partnerName }]} />
                  </div>
                ) : (
                  <label className="flex items-center gap-2 text-[12.5px] text-text2">
                    Läs in till
                    <select className="f" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                      {d.accounts.filter((a) => a.kind !== 'manual').map((a) => (
                        <option key={a.id} value={a.id}>{a.name}</option>
                      ))}
                      <option value="__new">+ Ny importkälla från filen…</option>
                    </select>
                  </label>
                )}
                <div className="flex items-center gap-2 text-[12.5px] text-text2">
                  Köp i filen är
                  <Segmented label="Teckenkonvention" value={signPlus ? 'plus' : 'minus'} onChange={(v) => setSignPlus(v === 'plus')} options={[{ value: 'plus', label: 'plus (+)' }, { value: 'minus', label: 'minus (−)' }]} />
                </div>
                {dateOrder && (
                  <div className="flex items-center gap-2 text-[12.5px] text-text2">
                    Datum är
                    <Segmented
                      label="Datumformat"
                      value={dateOrder}
                      onChange={(v) => (setDateOrder(v as 'dmy' | 'mdy'), setDateReason(''))}
                      options={[
                        { value: 'dmy', label: 'DD/MM/ÅÅÅÅ' },
                        { value: 'mdy', label: 'MM/DD/ÅÅÅÅ' }
                      ]}
                    />
                  </div>
                )}
              </div>
              <div className="-mt-1.5 text-label text-text2">
                {signReason}
                {dateOrder && dateReason ? ` Datumformat: ${dateReason}` : ''}
              </div>
              {!mappingOk && <div className="rounded-lg bg-neg-soft px-3 py-2 text-[12.5px]">Välj vilka kolumner som är datum, beskrivning och belopp.</div>}
              <div className="card sticky-head max-h-[480px] overflow-auto">
                <table className="w-full border-collapse">
                  <thead>
                    <tr>
                      {cols.map((col) => {
                        const cc = col.conf >= 90 ? 'var(--pos)' : col.conf >= 70 ? 'var(--warn)' : 'var(--neg)'
                        return (
                          <th key={col.index} className="th h-auto py-2.5 align-top">
                            <div className="mb-1 text-[11px] font-normal text-text3">
                              Kolumn {col.letter} · ”{col.header}”
                            </div>
                            <select
                              className="f w-full font-medium text-text"
                              aria-label={`Tolka kolumn ${col.letter} som`}
                              value={col.role}
                              onChange={(e) => {
                                const role = e.target.value as ColumnRole
                                setCols((cs) => cs.map((x) => (x.index === col.index ? { ...x, role, conf: 99 } : role !== 'Ignorera' && x.role === role ? { ...x, role: 'Ignorera' } : x)))
                              }}
                            >
                              {ROLES.map((r) => (
                                <option key={r}>{r}</option>
                              ))}
                            </select>
                            <div className="mt-1.5 flex items-center gap-1.5 text-[11px]" style={{ color: cc }}>
                              <span aria-hidden="true" className="h-[3px] max-w-[60px] flex-1 rounded-sm bg-surface2">
                                <span className="block h-[3px] rounded-sm" style={{ width: `${col.conf}%`, background: cc }} />
                              </span>
                              {col.conf} % säker{col.conf < 70 ? ' · kontrollera' : ''}
                            </div>
                          </th>
                        )
                      })}
                      <th className="th text-right">Tolkat belopp</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.slice(0, 12).map((r, i) => (
                      <tr key={i} style={{ opacity: r.duplicate ? 0.5 : r.valid ? 1 : 0.6 }}>
                        {cols.map((col) => (
                          <td key={col.index} className="td num h-[34px] max-w-[220px] truncate" style={{ textDecoration: r.duplicate && col.role !== 'Ignorera' ? 'line-through' : undefined, color: col.role === 'Ignorera' ? 'var(--text3)' : col.role === 'Belopp' ? 'var(--text2)' : undefined }}>
                            {file.rows[i][col.index]}
                          </td>
                        ))}
                        <td className="td num h-[34px] whitespace-nowrap text-right font-medium" style={{ color: r.duplicate ? 'var(--text3)' : !r.valid ? 'var(--neg)' : r.amount > 0 ? 'var(--pos)' : 'var(--text)' }}>
                          {r.duplicate ? 'Dubblett' : r.valid ? kr(r.amount, { decimals: 2, sign: true }) : 'Kan inte tolkas'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="text-label text-text3">
                Visar {Math.min(12, preview.rows.length)} av {preview.rows.length} rader. Överstrukna rader finns redan {shared ? 'i den gemensamma ekonomin' : 'i Saldo'} och hoppas över.
              </div>
              {shared && hh && (
                <section aria-label="Välj gemensamma kostnader" className="card overflow-hidden">
                  <div className="flex items-center gap-3 border-b border-line px-4 py-2.5">
                    <div className="flex-1">
                      <h2 className="m-0 text-[13px] font-semibold">Vilka rader är gemensamma?</h2>
                      <div className="text-label text-text2">
                        Förvalt: köp i kategorier som delas automatiskt. Det du inte väljer läses inte in och syns ingenstans i Saldo.
                      </div>
                    </div>
                    <Button onClick={() => setPicked(new Set(sharedRows.filter((x) => x.r.amount < 0).map((x) => x.i)))}>Alla köp</Button>
                    <Button onClick={() => setPicked(new Set())}>Inga</Button>
                  </div>
                  <div className="max-h-[420px] overflow-auto">
                    <table className="w-full border-collapse text-[12.5px]">
                      <tbody>
                        {sharedRows.map(({ i, r, categoryId }) => (
                          <tr key={i} className="border-b border-line" style={{ background: picked.has(i) ? 'var(--accentSoft)' : undefined }}>
                            <td className="w-9 pl-4">
                              <input
                                type="checkbox"
                                aria-label={`Ta med ${r.description}`}
                                checked={picked.has(i)}
                                onChange={() => setPicked((p) => {
                                  const n = new Set(p)
                                  if (n.has(i)) n.delete(i)
                                  else n.add(i)
                                  return n
                                })}
                              />
                            </td>
                            <td className="num h-[32px] w-[110px] whitespace-nowrap px-2 text-text2">{r.date}</td>
                            <td className="max-w-[320px] truncate px-2 font-medium">{tidy(r.description)}</td>
                            <td className="truncate px-2 text-text2">{categoryId ? c.name(categoryId) : 'Okategoriserad'}</td>
                            <td className="num whitespace-nowrap px-4 text-right font-medium" style={{ color: r.amount > 0 ? 'var(--pos)' : undefined }}>{kr(r.amount, { decimals: 2, sign: true })}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </div>
            <aside className="card sticky top-0 w-[300px] flex-none px-[18px] py-4" aria-label="Sammanfattning">
              <h2 className="mb-3 mt-0 text-[13px] font-semibold">Innan import</h2>
              <dl className="num m-0 grid grid-cols-[1fr_auto] gap-y-2 text-[13px]">
                <dt className="text-text2">Rader i filen</dt>
                <dd className="m-0">{preview.total}</dd>
                <dt className="text-text2">Nya transaktioner</dt>
                <dd className="m-0 font-semibold">{preview.newCount}</dd>
                <dt className="text-text2">Dubbletter som hoppas över</dt>
                <dd className="m-0">{preview.dupCount}</dd>
                {preview.invalid > 0 && (
                  <>
                    <dt className="text-text2">Rader som inte kan tolkas</dt>
                    <dd className="m-0 text-neg">{preview.invalid}</dd>
                  </>
                )}
                <dt className="text-text2">Period</dt>
                <dd className="m-0">{preview.from ? `${preview.from} – ${preview.to.slice(5)}` : '–'}</dd>
                <dt className="text-text2">Summa köp</dt>
                <dd className="m-0">{kr(preview.sumBuy, { decimals: 2 })}</dd>
                <dt className="text-text2">Inbetalningar</dt>
                <dd className="m-0">{kr(preview.sumPay, { decimals: 2, sign: true })}</dd>
              </dl>
              <div className="mt-3.5 rounded-md bg-surface2 px-2.5 py-2 text-label text-text2">Dubbletter känns igen på datum (±1 dag), belopp och beskrivning, även om filen överlappar en tidigare import.</div>
              <label className="mt-3.5 flex items-center gap-2 text-[12.5px]">
                <input type="checkbox" checked={saveProfile} onChange={() => setSaveProfile(!saveProfile)} /> {profile ? `Uppdatera profilen ”${profile.name}”` : 'Spara som importprofil'}
              </label>
              {shared && hh ? (
                <>
                  <div className="num mt-3.5 rounded-md bg-accent-soft px-2.5 py-2 text-[12.5px]">
                    <strong>{picked.size}</strong> av {sharedRows.length} rader valda · {kr(sharedRows.filter((x) => picked.has(x.i)).reduce((a, x) => a + x.r.amount, 0), { decimals: 2, sign: true })}
                    <div className="mt-0.5 text-label text-text2">Betalat av {whoName(hh, payer)} · fördelas efter inkomst (kan ändras per rad sedan)</div>
                  </div>
                  <Button variant="primary" disabled={!mappingOk || picked.size === 0} onClick={doImport} className="mt-3.5 h-[34px] w-full justify-center">
                    {picked.size ? `Läs in ${picked.size} till gemensamt` : 'Välj rader att läsa in'}
                  </Button>
                </>
              ) : (
                <Button variant="primary" disabled={!mappingOk || preview.newCount === 0} onClick={doImport} className="mt-3.5 h-[34px] w-full justify-center">
                  {preview.newCount ? `Importera ${preview.newCount} transaktioner` : 'Inget nytt att importera'}
                </Button>
              )}
            </aside>
          </div>
        )}

        {stage.s === 'done' && srec && hh && (
          <div className="mx-auto mt-10 max-w-[640px]">
            <div className="flex items-center gap-3">
              <SuccessMark size={40} />
              <div>
                <h2 className="m-0 text-[18px] font-semibold">{srec.itemIds.length} gemensamma kostnader inlästa</h2>
                <div className="num text-[12.5px] text-text2">
                  {srec.paidBy ? `Betalat av ${whoName(hh, srec.paidBy)}` : 'Excel-underlag'} · {srec.at.replace('T', ' ')} · syns bara i den gemensamma ekonomin
                </div>
              </div>
            </div>
            <div className="mt-5 flex gap-2">
              <Link className="btn btn-primary" to="/gemensamt" onClick={() => {
                const first = hh.items.find((i) => i.id === srec.itemIds[0])
                if (first) useStore.getState().setPeriod(first.date.slice(0, 7))
              }}>
                Visa avräkningen
              </Link>
              <Button onClick={reset}>Importera en till fil</Button>
              <span className="flex-1" />
              <Button className="text-neg" onClick={() => setUndoId(srec.id)}>
                Ångra importen
              </Button>
            </div>
          </div>
        )}

        {stage.s === 'done' && rec && (
          <div className="mx-auto mt-10 max-w-[640px]">
            <div className="flex items-center gap-3">
              <SuccessMark size={40} />
              <div>
                <h2 className="m-0 text-[18px] font-semibold">{rec.txIds.length} transaktioner importerade</h2>
                <div className="num text-[12.5px] text-text2">
                  Till {d.accounts.find((a) => a.id === rec.accountId)?.name} · {rec.at}
                </div>
              </div>
            </div>
            <div className="mt-5 grid grid-cols-4 gap-3">
              {[
                [rec.txIds.length, 'Importerade'],
                [rec.duplicates, 'Dubbletter överhoppade'],
                [recTx.filter((t) => !needsReview(t)).length, 'Kategoriserade direkt'],
                [recTx.filter(needsReview).length, 'Till Att granska']
              ].map(([n, l]) => (
                <div key={l} className="card px-3.5 py-3">
                  <div className="num text-[22px] font-semibold">{n}</div>
                  <div className="text-label text-text2">{l}</div>
                </div>
              ))}
            </div>
            <div className="mt-5 flex gap-2">
              {recTx.some(needsReview) && (
                <Link className="btn btn-primary" to="/granska">
                  Granska {recTx.filter(needsReview).length} transaktioner
                </Link>
              )}
              <Link className="btn" to={`/transaktioner?q=&manad=${recTx[0]?.date.slice(0, 7) ?? ''}`}>
                Visa importerade
              </Link>
              <Button onClick={reset}>Importera en till fil</Button>
              <span className="flex-1" />
              <Button className="text-neg" onClick={() => setUndoId(rec.id)}>
                Ångra importen
              </Button>
            </div>
          </div>
        )}
      </main>

      {excel && <ExcelImportDialog pending={excel} autoCats={hh ? undefined : ['boende', 'liv'].filter((id) => c.byId.has(id))} onClose={() => setExcel(null)} />}
      <Dialog open={!!sdel} onClose={() => setUndoId(null)} title={`Ta bort importen av ${sdel?.fileName}?`}>
        {sdel && (
          <>
            <p className="mb-[18px] mt-2 text-text2">{formatNumber(sdel.itemIds.length)} gemensamma kostnader från filen tas bort ur den gemensamma ekonomin. Du kan ångra med ⌘Z direkt efteråt.</p>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setUndoId(null)}>Avbryt</Button>
              <Button
                variant="danger"
                onClick={() => {
                  const n = sdel.itemIds.length
                  update((x) => {
                    const g = x.household!
                    const gone = new Set(sdel.itemIds)
                    g.items = g.items.filter((i) => !gone.has(i.id))
                    g.imports = g.imports.filter((i) => i.id !== sdel.id)
                  }, `borttagen gemensam import ${sdel.fileName}`)
                  setUndoId(null)
                  if (stage.s === 'done') reset()
                  toastUndo(`Importen av ${sdel.fileName} togs bort · ${formatNumber(n)} poster`)
                }}
              >
                Ta bort {formatNumber(sdel.itemIds.length)} poster
              </Button>
            </div>
          </>
        )}
      </Dialog>

      <Dialog open={!!del} onClose={() => setUndoId(null)} title={stage.s === 'done' ? `Ångra importen av ${del?.fileName}?` : `Ta bort importen av ${del?.fileName}?`}>
        {del && (
          <>
            <p className="mb-[18px] mt-2 text-text2">
              {formatNumber(delTx.length)} transaktioner från filen tas bort{delTx.some(needsReview) ? `, varav ${delTx.filter(needsReview).length} i Att granska` : ''}. Andra transaktioner och regler du skapat finns kvar. Du kan ångra med ⌘Z direkt efteråt.
            </p>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setUndoId(null)}>Avbryt</Button>
              <Button
                variant="danger"
                onClick={() => {
                  const n = delTx.length
                  update((x) => void removeTransactions(x, del.txIds), `borttagen import ${del.fileName}`)
                  setUndoId(null)
                  const undoing = stage.s === 'done'
                  if (undoing) reset()
                  toastUndo(undoing ? `Importen ångrades · ${formatNumber(n)} transaktioner borttagna` : `Importen av ${del.fileName} togs bort · ${formatNumber(n)} transaktioner`)
                }}
              >
                Ta bort {formatNumber(delTx.length)} transaktioner
              </Button>
            </div>
          </>
        )}
      </Dialog>
    </>
  )
}

/** Gör bankens versaler läsbara: ”ICA KVANTUM VALLENTUNA” → ”Ica Kvantum Vallentuna”. Kända märken behåller versaler. */
function tidy(s: string): string {
  if (s !== s.toUpperCase()) return s
  const keep = new Set(['ICA', 'SL', 'SAS', 'SJ', 'NK', 'AB', 'H&M', 'MAX', 'IKEA', 'OKQ8', 'ST1'])
  return s
    .toLowerCase()
    .split(/\s+/)
    .map((w) => (keep.has(w.toUpperCase()) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ')
}
