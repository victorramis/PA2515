import { useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Dialog } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Button, Field } from '@/components/ui/primitives'
import { toastError, toastUndo } from '@/components/ui/toast'
import { cap, isoDate, isoDateTime, monthLabel } from '@/lib/format'
import { useCats, useMoney } from '@/lib/hooks'
import { parseHouseholdWorkbook, planExcelImport, type ExcelHousehold } from '@/lib/household-excel'
import { readSheets } from '@/lib/sheets'
import { useData, useStore } from '@/store'

/** Ett tolkat Excel-underlag som väntar på att läsas in. */
export interface PendingExcel {
  fileName: string
  x: ExcelHousehold
}

/** Tolkar filen som ett underlag för gemensam ekonomi. Visar fel som notis och ger null. */
export async function readHouseholdExcel(fileName: string, data: ArrayBuffer): Promise<PendingExcel | null> {
  try {
    // Läses isolerat i en Worker (se lib/sheets.ts).
    return { fileName, x: parseHouseholdWorkbook(data, await readSheets(data)) }
  } catch (e) {
    toastError(`${fileName} kunde inte läsas: ${(e as Error).message}`)
    return null
  }
}

/** Knapp som väljer ett Excel-underlag (filväljaren i Mac-appen, annars webbläsarens). */
export function PickExcelButton({ onPicked, children, variant }: { onPicked: (p: PendingExcel) => void; children: React.ReactNode; variant?: 'primary' }) {
  const ref = useRef<HTMLInputElement>(null)
  const got = async (name: string, data: ArrayBuffer) => {
    const p = await readHouseholdExcel(name, data)
    if (p) onPicked(p)
  }
  return (
    <>
      <input
        ref={ref}
        type="file"
        accept=".xlsx,.xls"
        className="hidden"
        aria-label="Välj Excel-underlag"
        onChange={async (e) => {
          const f = e.target.files?.[0]
          if (f) got(f.name, await f.arrayBuffer())
          e.target.value = ''
        }}
      />
      <Button
        variant={variant}
        onClick={async () => {
          if (!window.saldo) return ref.current?.click()
          const f = await window.saldo.pickFile(['xlsx', 'xls'])
          if (f) got(f.name, f.data)
        }}
      >
        <Icon name="download" size={14} stroke={1.8} />
        {children}
      </Button>
    </>
  )
}

/**
 * Förhandsvisning av ett Excel-underlag: månad för månad vad Saldo räknar fram jämfört med Excel, och
 * vad som händer med det som redan finns. Allt hamnar i den gemensamma ekonomin.
 */
export function ExcelImportDialog({ pending, autoCats, onClose }: { pending: PendingExcel; autoCats?: string[]; onClose: () => void }) {
  const d = useData()
  const c = useCats()
  const update = useStore((s) => s.update)
  const setPeriod = useStore((s) => s.setPeriod)
  const nav = useNavigate()
  const { kr } = useMoney()
  const { x, fileName } = pending
  const months = x.months
  const first = months[0]?.month
  const last = months[months.length - 1]?.month
  const [paidThrough, setPaidThrough] = useState(last ?? '')
  const [replace, setReplace] = useState(true)
  const plan = useMemo(() => {
    try {
      return planExcelImport(d, c, x, { fileName, paidThrough: paidThrough || null, replace, autoCats: autoCats ?? d.household?.autoCats ?? [], today: isoDate(new Date()), now: isoDateTime(new Date()) })
    } catch {
      return null
    }
  }, [d, c, x, fileName, paidThrough, replace, autoCats])

  if (!plan || !first || !last) {
    return (
      <Dialog open onClose={onClose} title="Underlaget kunde inte läsas in">
        <p className="mb-4 mt-2 text-text2">{fileName} innehåller inga månader med kostnader.</p>
        <div className="flex justify-end">
          <Button onClick={onClose}>Stäng</Button>
        </div>
      </Dialog>
    )
  }

  const h = plan.household
  const me = h.myName
  const pa = h.partnerName
  const range = first === last ? monthLabel(first, 'name') : `${monthLabel(first, 'name')}–${monthLabel(last, 'name')}`
  const allMatch = plan.months.every((m) => m.excelPay === null || Math.abs(m.net - m.excelPay) < 0.05)
  const conflicts = plan.existing.items + plan.existing.manual
  // Inkomsten som gäller när underlaget börjar, och ändringar under dess månader.
  const incomeText = (['me', 'partner'] as const).map((w) => {
    const list = h.incomes.filter((i) => i.who === w).sort((a, b) => (a.from < b.from ? -1 : 1))
    const start = list.filter((i) => i.from <= `${first}-01`).pop() ?? list[0]
    const shown = [start, ...list.filter((i) => i.from > `${first}-01` && i.from <= `${last}-31`)].filter(Boolean)
    const when = (from: string) => (from < `${first}-01` ? `${first}-01` : from)
    return `${w === 'me' ? me : pa}: ${shown.map((i) => `${kr(i.amount)} från ${Number(when(i.from).slice(8))} ${monthLabel(when(i.from).slice(0, 7), 'short')}`).join(', ')}`
  })
  const catNames = h.autoCats.map((id) => c.name(id)).join(', ')

  const apply = () => {
    update((dd) => void (dd.household = structuredClone(h)), `inläst ${fileName}`)
    setPeriod(last)
    toastUndo(`${fileName} lästes in · ${plan.itemCount} poster i ${plan.months.length} månader`)
    onClose()
    nav('/gemensamt')
  }

  return (
    <Dialog open onClose={onClose} title="Läs in Excel-underlag" width={660} describedBy="excel-intro" className="max-h-[94vh] overflow-auto">
      <div className="mt-2 flex flex-col gap-3.5">
        <p id="excel-intro" className="m-0 text-text2">
          <strong className="font-semibold text-text">{fileName}</strong> · {cap(range)} {x.year} · {plan.itemCount} poster
        </p>
        <div className="flex items-start gap-2.5 rounded-lg bg-accent-soft px-3.5 py-2.5 text-[12.5px]">
          <Icon name="people" size={16} />
          <span>Allt läses in till den gemensamma ekonomin. Dina transaktioner, konton och kategorier ändras inte.</span>
        </div>

        <section aria-label="Månader i underlaget" className="max-h-[300px] overflow-auto rounded-lg border border-line">
          <table className="num w-full border-collapse text-[12.5px]">
            <thead className="sticky top-0 bg-surface2 text-text2">
              <tr>
                <th className="px-3 py-1.5 text-left font-normal">Månad</th>
                <th className="px-3 py-1.5 text-right font-normal">Poster</th>
                <th className="px-3 py-1.5 text-right font-normal">Kostnader</th>
                <th className="px-3 py-1.5 text-right font-normal">Att betala enligt Saldo</th>
                <th className="px-3 py-1.5 text-right font-normal">Enligt Excel</th>
                <th className="px-3 py-1.5 font-normal" aria-label="Status" />
              </tr>
            </thead>
            <tbody>
              {plan.months.map((m) => {
                const diff = m.excelPay === null ? null : m.net - m.excelPay
                return (
                  <tr key={m.month} className="border-t border-line">
                    <td className="px-3 py-1.5 font-medium">{cap(monthLabel(m.month, 'name'))}</td>
                    <td className="px-3 py-1.5 text-right text-text2">{m.count}</td>
                    <td className="px-3 py-1.5 text-right text-text2">{kr(m.total)}</td>
                    <td className="px-3 py-1.5 text-right font-medium">{Math.abs(m.net) < 0.5 ? 'Kvitt' : `${m.net > 0 ? pa : me} ${kr(Math.abs(m.net), { decimals: 2 })}`}</td>
                    <td className="px-3 py-1.5 text-right text-text2">{m.excelPay === null ? '–' : kr(m.excelPay, { decimals: 2 })}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-small">
                      {diff === null ? null : Math.abs(diff) < 0.05 ? <span className="text-pos">Stämmer</span> : <span className="text-warn">Skiljer {kr(Math.abs(diff), { decimals: 2 })}</span>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>
        {allMatch && <div className="-mt-2 text-small text-text3">Varje månad ger samma belopp som raden ”Betala” i Excel. Där köpen inte summerar till översiktsbladet finns en justeringsrad.</div>}

        <div className="text-[12.5px]">
          <div className="font-semibold">Inkomster efter skatt</div>
          {incomeText.map((t) => (
            <div key={t} className="num text-text2">{t}</div>
          ))}
        </div>

        <div className="text-[12.5px] text-text2">
          {plan.created
            ? `Från ${Number(h.start.slice(8))} ${monthLabel(h.start.slice(0, 7))} delas dina transaktioner${catNames ? ` i ${catNames}` : ''} automatiskt. Det går att ändra under Fördelning.`
            : plan.start.from !== plan.start.to
              ? `Dina transaktioner delas automatiskt från ${plan.start.to} i stället för ${plan.start.from}, eftersom underlaget redan innehåller era gemensamma köp fram till dess.`
              : `Dina transaktioner delas automatiskt från ${h.start} som tidigare.`}
          {plan.existing.auto > 0 && ` ${plan.existing.auto} av dina transaktioner under ${range} som delats via kategori räknas därför inte längre i det gemensamma. De finns kvar bland dina transaktioner.`}
        </div>

        {conflicts > 0 && (
          <label className="flex items-start gap-2 rounded-lg border border-line px-3.5 py-2.5 text-[12.5px]">
            <input type="checkbox" className="mt-0.5" checked={replace} onChange={() => setReplace(!replace)} />
            <span>
              <span className="font-medium">Ersätt det som redan finns i det gemensamma för {range}</span>
              <span className="block text-text2">
                {[plan.existing.items && `${plan.existing.items} gemensamma poster`, plan.existing.manual && `${plan.existing.manual} transaktioner du delat för hand`].filter(Boolean).join(' och ')}. Utan ersätt räknas de med utöver underlaget.
              </span>
            </span>
          </label>
        )}

        <Field label="Redan betalda" className="w-[260px]">
          <select className="f h-[30px]" value={paidThrough} onChange={(e) => setPaidThrough(e.target.value)}>
            <option value="">Ingen månad</option>
            {months.map((m) => (
              <option key={m.month} value={m.month}>
                {m.month === first ? cap(monthLabel(m.month, 'name')) : `${cap(monthLabel(first, 'name'))}–${monthLabel(m.month, 'name')}`}
              </option>
            ))}
          </select>
        </Field>

        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Avbryt</Button>
          <Button variant="primary" onClick={apply}>
            Läs in {plan.itemCount} poster
          </Button>
        </div>
      </div>
    </Dialog>
  )
}
