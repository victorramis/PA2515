import { checkBackup, safeParse } from '@/lib/safe-json'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { usePrivateLock } from '@/components/layout/PrivateLock'
import { Topbar } from '@/components/layout/Topbar'
import { Dialog } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Button, Segmented, Switch } from '@/components/ui/primitives'
import { toastError, toastOk } from '@/components/ui/toast'
import { saveText, toCsv } from '@/lib/actions'
import { formatNumber, isoDate, parseAmount } from '@/lib/format'
import { useCats } from '@/lib/hooks'
import { KOMMUNER } from '@/lib/pension-sim'
import type { AppData, Settings } from '@/lib/types'
import { DEFAULT_SETTINGS } from '@/data/seed'
import { initials } from '@/lib/profiles'
import { alertSettings } from '@/lib/alerts'
import { hasHolding, setHolding } from '@/lib/pension-map'
import { useData, useStore, type Theme } from '@/store'
import { ClaudeSettings, useClaudeKey } from '@/pages/FragaClaude'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const SUGGESTED_REDIRECT = 'https://localhost/saldo-callback'

function Row({ children }: { children: ReactNode }) {
  return <div className="flex items-center gap-4 border-b border-line px-4 py-3 last:border-b-0">{children}</div>
}
function Label({ title, sub, id }: { title: ReactNode; sub?: ReactNode; id?: string }) {
  return (
    <div className="flex-1">
      <div id={id}>{title}</div>
      {sub && <div className="num text-label text-text3">{sub}</div>}
    </div>
  )
}
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h2 className="mb-2 mt-0 text-[13px] font-semibold">{title}</h2>
      <div className="card">{children}</div>
    </section>
  )
}

export function Installningar() {
  const d = useData()
  const hash = useLocation().hash
  useEffect(() => {
    if (hash) requestAnimationFrame(() => document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' }))
  }, [hash])
  const priv = usePrivateLock()
  const update = useStore((s) => s.update)
  const theme = useStore((s) => s.theme)
  const setTheme = useStore((s) => s.setTheme)
  const resetData = useStore((s) => s.resetData)
  const c = useCats()
  const s = d.settings
  const [confirm, setConfirm] = useState<null | 'empty' | 'example' | 'user'>(null)
  const { profile, profiles, renameProfile, removeProfile, switchUser } = useStore()
  const keyInput = useRef<HTMLInputElement>(null)
  const restoreInput = useRef<HTMLInputElement>(null)
  const set = (p: Partial<Settings>) => update((x) => void Object.assign(x.settings, p))
  const [claudeKey, setClaudeKey] = useClaudeKey()

  const importKey = async () => {
    try {
      if (window.saldo) {
        const k = await window.saldo.importKeyFile()
        if (k) {
          const appId = k.appId ?? (UUID.test(s.key?.appId ?? '') ? s.key!.appId : '')
          // Ny nyckel: anslutningen behöver testas igen innan banker kan kopplas.
          update((x) => void (x.settings.key = { fileName: k.fileName, importedAt: k.importedAt, appId }))
          toastOk(appId ? 'Nyckeln är importerad. Testar anslutningen…' : 'Nyckeln är importerad. Ange applikations-id:t och testa anslutningen.')
          if (appId) testConnection(appId)
        }
      } else keyInput.current?.click()
    } catch (e) {
      toastError((e as Error).message)
    }
  }

  const [testing, setTesting] = useState(false)
  const [testErr, setTestErr] = useState<string | null>(null)
  const testConnection = async (appId = s.key?.appId ?? '') => {
    if (!window.saldo) return
    setTesting(true)
    setTestErr(null)
    const r = await window.saldo.eb.application(appId)
    setTesting(false)
    if (!r.ok) {
      setTestErr(r.status === 401 ? `Enable Banking godkände inte nyckeln (${r.error}). Kontrollera att .pem-filen och applikations-id:t hör ihop.` : r.error)
      update((x) => x.settings.key && Object.assign(x.settings.key, { active: undefined, environment: undefined, redirectUrl: undefined }))
      return
    }
    const a = r.data
    update((x) => {
      if (!x.settings.key) return
      const keep = a.redirect_urls.includes(x.settings.key.redirectUrl ?? '') ? x.settings.key.redirectUrl : a.redirect_urls[0]
      Object.assign(x.settings.key, { appName: a.name, environment: a.environment, active: a.active, redirectUrl: keep })
    })
    if (!a.redirect_urls.length) setTestErr('Applikationen saknar omdirigeringsadress. Lägg till en i Enable Bankings Control Panel.')
    else toastOk(a.active ? `Anslutningen fungerar · ${a.name} är aktiv` : `Anslutningen fungerar, men ${a.name} är inte aktiverad än`)
  }

  const exportData = async (fmt: 'csv' | 'json') => {
    if (fmt === 'json') {
      const f = await saveText(`saldo-export-${isoDate(new Date())}.json`, JSON.stringify(d, null, 2))
      if (f) toastOk('All data exporterad som JSON')
    } else {
      const rows = [['Datum', 'Beskrivning', 'Banktext', 'Konto', 'Kategori', 'Huvudkategori', 'Belopp', 'Anteckning']]
      d.transactions.forEach((t) => rows.push([t.date, t.description, t.raw, d.accounts.find((a) => a.id === t.accountId)?.name ?? '', c.name(t.categoryId), t.categoryId ? c.main(t.categoryId)?.name ?? '' : '', formatNumber(t.amount, 2), t.note ?? '']))
      const f = await saveText(`saldo-transaktioner-${isoDate(new Date())}.csv`, toCsv(rows))
      if (f) toastOk(`${d.transactions.length} transaktioner exporterade som CSV`)
    }
  }

  const restore = async (file: File) => {
    try {
      if (file.size > 200 * 1024 * 1024) throw new Error('Filen är för stor.')
      const parsed = safeParse(await file.text())
      checkBackup(parsed)
      const data = parsed as unknown as AppData
      update((x) => {
        for (const k of Object.keys(data) as (keyof AppData)[]) (x as unknown as Record<string, unknown>)[k] = data[k]
      }, 'återställning')
      toastOk(`Återställt från ${file.name}`)
    } catch (e) {
      toastError((e as Error).message)
    }
  }

  return (
    <>
      <Topbar title="Inställningar" />
      <main className="flex-1 overflow-auto px-7 pb-7 pt-5">
        <input ref={keyInput} type="file" accept=".pem,.key" className="hidden" onChange={async (e) => {
          const f = e.target.files?.[0]
          if (!f) return
          if (!(await f.text()).includes('PRIVATE KEY')) toastError('Filen innehåller ingen privat nyckel.')
          else {
            set({ key: { fileName: f.name, importedAt: isoDate(new Date()), appId: s.key?.appId ?? 'a3f1c0e2-••••-••••-••••-7b42' } })
            toastOk('Nyckeln är importerad')
          }
          e.target.value = ''
        }} />
        <input ref={restoreInput} type="file" accept=".json" className="hidden" onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) restore(f)
          e.target.value = ''
        }} />
        <div className="mx-auto flex max-w-[720px] flex-col gap-[22px]">
          <Section title="Användare">
            <Row>
              <span aria-hidden="true" className="flex h-8 w-8 flex-none items-center justify-center rounded-full text-[12px] font-semibold text-white" style={{ background: profile?.color }}>
                {initials(profile?.name ?? '')}
              </span>
              <label htmlFor="pname" className="flex-1">
                Namn
                <div className="text-label text-text3">Visas i sidopanelen och när Saldo startar</div>
              </label>
              <input
                id="pname"
                key={profile?.id + (profile?.name ?? '')}
                className="f w-[220px]"
                defaultValue={profile?.name}
                maxLength={40}
                onBlur={(e) => {
                  const v = e.target.value.trim()
                  if (profile && v && v !== profile.name) renameProfile(profile.id, v).then(() => toastOk(`Bytte namn till ${v}`))
                }}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              />
            </Row>
            {profile?.demo && (
              <Row>
                <Label title="Demoanvändare" sub="Innehåller påhittad exempeldata för att visa Saldo. Återställ för att börja om med orörd exempeldata inför nästa visning." />
                <Button onClick={() => setConfirm('example')}>Återställ exempeldata</Button>
              </Row>
            )}
            <Row>
              <Label title="Byt användare" sub={`${profiles.length} ${profiles.length === 1 ? 'användare' : 'användare'} på den här datorn. Varje användare har egen data.`} />
              <Button onClick={() => switchUser()}>Byt användare…</Button>
            </Row>
            <Row>
              <Label title="Ta bort användaren" sub="Tar bort användaren med all data och Enable Banking-nyckel från den här datorn" />
              <Button className="text-neg" onClick={() => setConfirm('user')}>
                Ta bort {profile?.name}…
              </Button>
            </Row>
          </Section>

          <Section title="Utseende">
            <Row>
              <Label title="Tema" sub="Följer macOS som standard" />
              <Segmented<Theme> label="Tema" value={theme} onChange={setTheme} options={[{ value: 'system', label: 'System' }, { value: 'light', label: 'Ljust' }, { value: 'dark', label: 'Mörkt' }]} />
            </Row>
          </Section>

          <Section title="Bankdata">
            <Row>
              <Label title="Hämta transaktioner via" sub="Gäller alla bankkonton. Kort som Amex importeras alltid från fil." />
              <Segmented label="Hämta transaktioner via" value={s.dataMode} onChange={(v) => set({ dataMode: v })} options={[{ value: 'bank', label: 'Open banking' }, { value: 'csv', label: 'Endast CSV-import' }]} />
            </Row>
            {s.dataMode === 'bank' ? (
              <>
                <Row>
                  <details className="flex-1">
                    <summary className="!py-0 text-[13px]">Så kommer du igång med Enable Banking</summary>
                    <ol className="mb-0 mt-2 flex flex-col gap-1.5 pl-[18px] text-[12.5px] leading-[1.5] text-text2">
                      <li>Logga in på enablebanking.com och öppna <strong>API applications</strong> i Control Panel.</li>
                      <li>Välj miljön <strong>Production</strong> och låt webbläsaren skapa nyckeln. Namn: t.ex. Saldo.</li>
                      <li>Omdirigeringsadress: <code>{SUGGESTED_REDIRECT}</code>. Saldo fångar den innan den laddas, så adressen behöver inte finnas.</li>
                      <li>Production kräver även beskrivning, e-post för dataskydd samt adresser till integritetspolicy och villkor. För eget bruk räcker din e-post och en sida du själv äger.</li>
                      <li>Tryck <strong>Register</strong>. Filen <code>&lt;applikations-id&gt;.pem</code> hamnar i Hämtade filer. Spara den säkert.</li>
                      <li>Aktivera appen med <strong>Activate by linking accounts</strong>: välj din bank och logga in med BankID. Då kan appen läsa dina egna konton utan avtal.</li>
                      <li>Importera .pem-filen här och tryck <strong>Testa anslutning</strong>. Koppla sedan banken under Konton.</li>
                    </ol>
                  </details>
                </Row>
                <Row>
                  <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-soft text-accent">
                    <Icon name="key" size={16} stroke={1.8} />
                  </span>
                  <Label title={<span className="font-medium">Enable Banking-nyckel</span>} sub={s.key ? `${s.key.fileName} · importerad ${s.key.importedAt} · lagrad krypterat på den här datorn` : 'Ingen nyckel importerad. Bankkoppling kräver nyckelfilen (.pem) från Enable Banking.'} />
                  <Button variant={s.key ? 'default' : 'primary'} onClick={importKey}>
                    {s.key ? 'Importera ny fil…' : 'Importera nyckel…'}
                  </Button>
                </Row>
                {s.key && (
                  <Row>
                    <Label title="Applikations-id" sub="Står i filnamnet och i Control Panel" />
                    <input
                      key={s.key.appId}
                      className="f num w-[300px] font-mono text-[12px]"
                      defaultValue={s.key.appId}
                      placeholder="aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
                      aria-label="Applikations-id"
                      onBlur={(e) => {
                        const v = e.target.value.trim()
                        if (v === s.key!.appId) return
                        if (!UUID.test(v)) return toastError('Applikations-id ska se ut som aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.')
                        update((x) => void Object.assign(x.settings.key!, { appId: v, active: undefined, environment: undefined, redirectUrl: undefined }))
                      }}
                    />
                  </Row>
                )}
                {s.key && window.saldo && (
                  <Row>
                    <div className="flex-1">
                      <div>Anslutning</div>
                      <div className="text-label" style={{ color: testErr ? 'var(--neg)' : s.key.redirectUrl ? (s.key.active ? 'var(--pos)' : 'var(--warn)') : 'var(--text3)' }}>
                        {testErr ??
                          (s.key.redirectUrl
                            ? `${s.key.appName ?? 'Applikationen'} · ${s.key.environment === 'PRODUCTION' ? 'Production' : s.key.environment === 'SANDBOX' ? 'Sandbox (testbanker)' : s.key.environment} · ${s.key.active ? 'aktiv' : 'inte aktiverad – länka dina konton i Control Panel'}`
                            : 'Inte testad än')}
                      </div>
                      {s.key.redirectUrl && <div className="num text-small text-text3">Omdirigering: {s.key.redirectUrl}</div>}
                    </div>
                    <Button variant={s.key.redirectUrl ? 'default' : 'primary'} disabled={testing || !UUID.test(s.key.appId)} onClick={() => testConnection()}>
                      {testing ? 'Testar…' : 'Testa anslutning'}
                    </Button>
                  </Row>
                )}
                <Row>
                  <Label title="Synka automatiskt" sub="Medan Saldo är öppet. Bankerna begränsar hur ofta data får hämtas utan att du är inloggad." />
                  <select className="f" value={s.syncEvery} onChange={(e) => set({ syncEvery: e.target.value })}>
                    {['Var 6:e timme', 'Var 12:e timme', 'Endast manuellt'].map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </select>
                </Row>
                <Row>
                  <Label title="Påminn innan samtycke går ut" sub="Visas på Översikt och som notis" />
                  <select className="f" value={s.consentReminder} onChange={(e) => set({ consentReminder: Number(e.target.value) })}>
                    {[14, 7, 3].map((o) => (
                      <option key={o} value={o}>{o} dagar före</option>
                    ))}
                  </select>
                </Row>
              </>
            ) : (
              <>
                <Row>
                  <Label title="Påminn mig att ladda upp nya filer" sub="Visas på Översikt med en knapp till Import" />
                  <select className="f" value={s.csvReminder} onChange={(e) => set({ csvReminder: e.target.value })}>
                    {['Varje månad, den 1:a', 'Varannan vecka', 'Aldrig'].map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </select>
                </Row>
                <Row>
                  <Label title="Bevaka mapp" sub="Nya CSV-filer i mappen förhandsgranskas automatiskt" />
                  <code className="text-label text-text2">{s.watchFolder}</code>
                </Row>
                <Row>
                  <div className="flex-1 text-label text-text3">Ingen nyckel eller bankkoppling används. Befintliga kopplingar pausas och kan slås på igen.</div>
                </Row>
              </>
            )}
          </Section>

          <Section title="Pension">
            <Row>
              <Label id="sw-holding" title="Jag har ett eget företag" sub="Visar företagets kapital i Pension och räknar med fakturering, försäljning, lön och utdelning i planeringen. Av: företaget döljs och räknas inte med." />
              <Switch checked={hasHolding(d)} onChange={(v) => update((x) => setHolding(x, v))} labelledBy="sw-holding" />
            </Row>
          </Section>

          <section aria-label="Fråga Claude">
            <h2 className="mb-2 mt-0 text-[13px] font-semibold">Fråga Claude</h2>
            <ClaudeSettings status={claudeKey} setStatus={setClaudeKey} />
          </section>

          <Section title="Kategorisering">
            {(
              [
                ['ai', 'AI-hjälp', 'Föreslår kategori när regler och inlärning inte räcker. Skickar bara beskrivning och belopp, aldrig kontonummer.'],
                ['learn', 'Lär av mina val', 'Samma handlare får samma kategori nästa gång'],
                ['rules', 'Använd regler på nya transaktioner', 'Regler körs vid synk och import']
              ] as const
            ).map(([k, t, sub]) => (
              <Row key={k}>
                <Label id={`sw-${k}`} title={t} sub={sub} />
                <Switch checked={s[k]} onChange={(v) => set({ [k]: v })} labelledBy={`sw-${k}`} />
              </Row>
            ))}
          </Section>

          <div id="varningar">
            <Section title="Varningar">
              {(
                [
                  ['bigPurchase', 'Stora köp', 'Köp över 3 000 kr som är mycket större än vanligt i kategorin'],
                  ['duplicates', 'Möjliga dubbeldragningar', 'Samma belopp hos samma handlare inom två dagar'],
                  ['prices', 'Prishöjningar och nya prenumerationer', 'När en återkommande betalning blir dyrare eller en ny dyker upp'],
                  ['pace', 'Hög utgiftstakt', 'När månadens prognos ligger mer än 15 % över snittet'],
                  ['income', 'Utebliven inkomst', 'När lönen eller en annan månadsinkomst är mer än fyra dagar sen'],
                  ['loans', 'Räntebindning som löper ut', 'Två månader innan bindningstiden för ett lån tar slut']
                ] as const
              ).map(([k, t, sub]) => (
                <Row key={k}>
                  <Label id={`sw-al-${k}`} title={t} sub={sub} />
                  <Switch checked={alertSettings(d)[k]} onChange={(v) => update((x) => (x.settings.alerts = { ...alertSettings(x), [k]: v }))} labelledBy={`sw-al-${k}`} />
                </Row>
              ))}
              {!!d.dismissedAlerts?.length && (
                <Row>
                  <Label title="Stängda varningar" sub={`${d.dismissedAlerts.length} varningar är stängda och visas inte igen.`} />
                  <Button onClick={() => update((x) => (x.dismissedAlerts = []), 'Visa stängda varningar')}>Visa igen</Button>
                </Row>
              )}
            </Section>
          </div>

          <Section title="Säkerhet">
            <Row>
              <Label id="sw-touch" title="Lås med Touch ID" sub="Krävs när appen öppnas, efter inaktivitet, när skärmen låses och före export. Kräver en Mac med Touch ID." />
              <Switch checked={s.touchId} onChange={(v) => set({ touchId: v })} labelledBy="sw-touch" />
            </Row>
            <Row>
              <Label title="Lås privata delar" sub="Bara den gemensamma ekonomin visas tills du låser upp med Touch ID. Kortkommando ⌘L." />
              <Button onClick={() => priv.lock()}>
                <Icon name="lock" size={14} /> Lås nu
              </Button>
            </Row>
            <Row>
              <Label id="sw-hide" title="Dölj belopp vid start" sub="Bra när du delar skärmen" />
              <Switch checked={s.hideOnStart} onChange={(v) => set({ hideOnStart: v })} labelledBy="sw-hide" />
            </Row>
            <Row>
              <Label title="Lås efter inaktivitet" />
              <select className="f" value={s.lockAfter} onChange={(e) => set({ lockAfter: e.target.value })}>
                {['5 minuter', '15 minuter', '1 timme'].map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            </Row>
          </Section>

          <Section title="Säkerhetskopior och export">
            <Row>
              <Label
                title="Lagring på den här datorn"
                sub="All data sparas krypterad (AES-256-GCM, nyckeln i macOS nyckelring). Föregående version sparas också, krypterad. Saldo gör inga automatiska kopior till iCloud eller andra tjänster."
              />
            </Row>
            <Row>
              <Label title="Exportera all data" sub="Transaktioner, kategorier, regler och pensioner. Exporten är okrypterad: förvara den säkert och radera den när den inte behövs." />
              <Button onClick={() => exportData('csv')}>CSV</Button>
              <Button onClick={() => exportData('json')}>JSON</Button>
            </Row>
            <Row>
              <Label title="Återställ från säkerhetskopia" sub="En JSON-export från Saldo" />
              <Button onClick={() => restoreInput.current?.click()}>Välj kopia…</Button>
            </Row>
          </Section>

          <Section title="Skattesatser">
            <Row>
              <label htmlFor="tk" className="flex-1">Kommun</label>
              <select id="tk" className="f" value={s.municipality} onChange={(e) => set({ municipality: e.target.value, taxRate: KOMMUNER[e.target.value] ?? s.taxRate })}>
                {Object.keys(KOMMUNER).map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </Row>
            <PctRow id="tr" label="Kommunal- och regionskatt" v={s.taxRate} onCommit={(v) => set({ taxRate: v })} unit="%" />
            <PctRow id="kyr" label="Kyrkoavgift" v={s.churchFee} onCommit={(v) => set({ churchFee: v })} unit="%" />
            <PctRow id="sg" label="Skiktgräns statlig skatt (per år)" v={s.stateTaxThreshold} onCommit={(v) => set({ stateTaxThreshold: v })} unit="kr" decimals={0} w={100} />
            <Row>
              <div className="flex-1 text-label text-text3">Värdena används i pensionsplaneringen. Kontrollera dem mot Skatteverket varje år.</div>
              <Button onClick={() => set({ municipality: DEFAULT_SETTINGS.municipality, taxRate: DEFAULT_SETTINGS.taxRate, churchFee: DEFAULT_SETTINGS.churchFee, stateTaxThreshold: DEFAULT_SETTINGS.stateTaxThreshold })}>Återställ standard</Button>
            </Row>
          </Section>

          <Section title="Data">
            <Row>
              <Label title="Exempeldata" sub="Påhittad svensk privatekonomi för två år, Vallentuna" />
              <Button onClick={() => setConfirm('example')}>Återställ exempeldata</Button>
            </Row>
            <Row>
              <Label title="Rensa all data" sub="Tar bort konton, transaktioner, regler och pensioner från den här datorn" />
              <Button className="text-neg" onClick={() => setConfirm('empty')}>
                Rensa…
              </Button>
            </Row>
          </Section>
        </div>
      </main>
      <Dialog open={!!confirm} onClose={() => setConfirm(null)} title={confirm === 'user' ? `Ta bort ${profile?.name}?` : confirm === 'empty' ? 'Rensa all data?' : 'Återställ exempeldata?'}>
        {confirm === 'user' ? (
          <>
            <p className="mb-2 mt-2 text-text2">Användaren och allt som hör till den tas bort från den här datorn:</p>
            <ul className="m-0 mb-3 flex flex-col gap-1 pl-[18px] text-[13px]">
              {(dataSummary(d).length ? dataSummary(d) : [{ label: 'Inställningar', sub: undefined }]).filter((it) => !it.label.startsWith('Pensionsplaneringens')).map((it) => (
                <li key={it.label}>
                  <strong className="num font-semibold">{it.label}</strong>
                  {it.sub && <span className="num text-text2"> · {it.sub}</span>}
                </li>
              ))}
              {s.key && <li><strong className="font-semibold">Enable Banking-nyckeln</strong></li>}
            </ul>
            <p className="mb-[18px] mt-0 text-small text-text3">Det går inte att ångra. Exportera gärna först (JSON). Andra användare påverkas inte.</p>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setConfirm(null)}>Avbryt</Button>
              <Button
                variant="danger"
                onClick={async () => {
                  const n = profile?.name
                  setConfirm(null)
                  if (profile) await removeProfile(profile.id)
                  toastOk(`${n} är borttagen`)
                }}
              >
                Ta bort {profile?.name}
              </Button>
            </div>
          </>
        ) : (() => {
          const items = dataSummary(d)
          const empty = confirm === 'empty'
          return (
            <>
              <p className="mb-2 mt-2 text-text2">{empty ? (items.length ? 'Det här tas bort från den här datorn:' : 'Det finns inga konton, transaktioner eller pensioner sparade.') : items.length ? 'Det här ersätts med påhittad exempeldata:' : 'Appen fylls med påhittad exempeldata.'}</p>
              {items.length > 0 && (
                <ul className="m-0 mb-3 flex flex-col gap-1 pl-[18px] text-[13px]">
                  {items.map((it) => (
                    <li key={it.label}>
                      <strong className="num font-semibold">{it.label}</strong>
                      {it.sub && <span className="num text-text2"> · {it.sub}</span>}
                    </li>
                  ))}
                </ul>
              )}
              <p className="mb-[18px] mt-0 text-small text-text3">Inställningarna, Enable Banking-nyckeln och skattesatserna finns kvar. {empty ? 'Det går inte att ångra. Exportera gärna först (JSON).' : ''}</p>
              <div className="flex justify-end gap-2">
                <Button onClick={() => setConfirm(null)}>Avbryt</Button>
                <Button
                  variant={empty ? 'danger' : 'primary'}
                  disabled={empty && !items.length}
                  onClick={() => {
                    resetData(empty ? 'empty' : 'example')
                    toastOk(empty ? `All data är rensad${items.length ? ': ' + items.map((i) => i.label).join(', ') : ''}` : 'Exempeldata är återställd')
                    setConfirm(null)
                  }}
                >
                  {empty ? 'Rensa all data' : 'Återställ exempeldata'}
                </Button>
              </div>
            </>
          )
        })()}
      </Dialog>
    </>
  )
}

/** Vad som finns sparat, i klartext, för bekräftelsedialogerna. Bara det som finns tas med. */
function dataSummary(d: AppData): { label: string; sub?: string }[] {
  const n = (x: number, one: string, many: string) => `${formatNumber(x)} ${x === 1 ? one : many}`
  const out: { label: string; sub?: string }[] = []
  if (d.transactions.length) out.push({ label: n(d.transactions.length, 'transaktion', 'transaktioner'), sub: d.imports.length ? n(d.imports.length, 'import', 'importer') : undefined })
  if (d.accounts.length) out.push({ label: n(d.accounts.length, 'konto', 'konton'), sub: d.accounts.map((a) => a.name).slice(0, 3).join(', ') + (d.accounts.length > 3 ? ' …' : '') })
  if (d.rules.length) out.push({ label: n(d.rules.length, 'kategoriseringsregel', 'kategoriseringsregler') })
  if (d.profiles.length) out.push({ label: n(d.profiles.length, 'importprofil', 'importprofiler') })
  const last = d.snapshots[d.snapshots.length - 1]
  if (last) {
    const withValue = d.pensions.filter((p) => d.snapshots.some((s) => s.values[p.id]))
    const total = Object.values(last.values).reduce((a, v) => a + v.value, 0)
    out.push({
      label: `Pensionsdata: ${n(withValue.length, 'pension', 'pensioner')} och ${n(d.snapshots.length, 'hämtning', 'hämtningar')} från minPension`,
      sub: `senast ${last.fetchedAt.slice(0, 10)}, totalt ${formatNumber(Math.round(total))} kr`
    })
  }
  if (d.privateAssets.length) out.push({ label: n(d.privateAssets.length, 'privat tillgång', 'privata tillgångar'), sub: d.privateAssets.map((a) => a.name).join(', ') })
  out.push({ label: 'Pensionsplaneringens scenarier', sub: 'återställs till standard' })
  return d.transactions.length || d.accounts.length || last || d.privateAssets.length ? out : []
}

function PctRow({ id, label, v, onCommit, unit, decimals = 2, w = 80 }: { id: string; label: string; v: number; onCommit: (v: number) => void; unit: string; decimals?: number; w?: number }) {
  const [text, setText] = useState(formatNumber(v, decimals))
  useEffect(() => setText(formatNumber(v, decimals)), [v, decimals])
  return (
    <Row>
      <label htmlFor={id} className="flex-1">
        {label}
      </label>
      <input
        id={id}
        className="f num text-right"
        style={{ width: w }}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const n = parseAmount(text)
          if (n === null || n < 0) return setText(formatNumber(v, decimals))
          setText(formatNumber(n, decimals))
          if (n !== v) onCommit(n)
        }}
      />
      <span className="text-text2">{unit}</span>
    </Row>
  )
}
