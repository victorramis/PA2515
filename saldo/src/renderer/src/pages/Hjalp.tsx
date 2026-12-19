import { useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Topbar } from '@/components/layout/Topbar'
import { Icon, type IconName } from '@/components/ui/icon'
import { Button } from '@/components/ui/primitives'
import { needsReview } from '@/lib/categorize'
import { useStore } from '@/store'

/**
 * Hjälp: en kom igång-guide som bockar av stegen utifrån användarens data, vanliga frågor med sökning
 * och kortkommandon. Sidan visar inga belopp, så den går att öppna även när de privata delarna är låsta
 * (då visas stegen utan status).
 */

/* ---------- Kom igång ---------- */

interface Step {
  id: string
  icon: IconName
  title: string
  body: ReactNode
  optional?: boolean
  done: boolean | null
  actions: { label: string; to?: string; run?: () => void; primary?: boolean }[]
}

function useSteps(): Step[] {
  const data = useStore((s) => s.data)
  const locked = useStore((s) => s.privateLocked)
  const setIntro = useStore((s) => s.setIntro)
  const known = !!data && !locked
  const st = (v: boolean) => (known ? v : null)
  const tx = data?.transactions ?? []
  return [
    {
      id: 'intro',
      icon: 'sparkle',
      title: 'Se introduktionen',
      body: 'En film på drygt en minut om vad Saldo kan och hur du kommer igång.',
      optional: true,
      done: null,
      actions: [{ label: 'Spela filmen', run: () => setIntro('manual') }]
    },
    {
      id: 'accounts',
      icon: 'bank',
      title: 'Lägg till dina konton',
      body: (
        <>
          Koppla banken med BankID under <b>Konton</b> så hämtas transaktionerna automatiskt. Du kan också läsa in en fil från banken eller kortföretaget (CSV, Excel eller PDF) under <b>Import</b>. Saldo känner igen formatet och hoppar över dubbletter.
        </>
      ),
      done: st((data?.accounts.length ?? 0) > 0 || tx.length > 0),
      actions: [
        { label: 'Koppla bank', to: '/konton', primary: true },
        { label: 'Importera fil', to: '/import' }
      ]
    },
    {
      id: 'review',
      icon: 'inbox',
      title: 'Granska kategorierna',
      body: (
        <>
          Saldo sätter kategori på det mesta själv. Det som är osäkert hamnar i <b>Att granska</b>. Använd siffertangenterna för att välja kategori snabbt – Saldo lär sig av dina val och skapar regler, så det blir färre att granska nästa gång.
        </>
      ),
      done: st(tx.length > 0 && !tx.some(needsReview)),
      actions: [{ label: 'Öppna Att granska', to: '/granska', primary: true }]
    },
    {
      id: 'overview',
      icon: 'chart',
      title: 'Följ upp månaden',
      body: (
        <>
          <b>Översikt</b> visar inkomster, utgifter och sparande för vald månad. I <b>Analys</b> kan du klicka dig ner till kategorier, handlare och enskilda köp och jämföra med tidigare månader.
        </>
      ),
      done: null,
      actions: [
        { label: 'Översikt', to: '/' },
        { label: 'Analys', to: '/analys' }
      ]
    },
    {
      id: 'pension',
      icon: 'pie',
      title: 'Hämta din pension',
      body: (
        <>
          Logga in på minPension med BankID direkt i Saldo så hämtas allmän pension, tjänstepension och privat sparande. Under <b>Planera</b> jämför du scenarier: när du kan sluta jobba och om hushållets pengar räcker. Utgifterna gäller hela hushållet, och har du ett eget företag kan du lägga till fler personer som tar ut lön.
        </>
      ),
      done: st((data?.pensions.length ?? 0) > 0),
      actions: [
        { label: 'Hämta från minPension', to: '/pension/hamta', primary: true },
        { label: 'Planera', to: '/pension/planera' }
      ]
    },
    {
      id: 'touchid',
      icon: 'fingerprint',
      title: 'Lås med Touch ID',
      body: 'Rekommenderas. Saldo låses när appen öppnas, efter en stunds inaktivitet, när skärmen låses och vid viloläge. Touch ID krävs också före export.',
      done: st(!!data?.settings.touchId),
      actions: [{ label: 'Säkerhetsinställningar', to: '/installningar' }]
    },
    {
      id: 'shared',
      icon: 'people',
      title: 'Starta den gemensamma ekonomin',
      body: 'Bor ni ihop? Lägg in era inkomster och gemensamma kostnader, välj fördelning (efter inkomst, 50/50 eller på en av er) så räknar Saldo ut vem som ska betala vem.',
      optional: true,
      done: data?.household ? true : st(false),
      actions: [{ label: 'Gemensam ekonomi', to: '/gemensamt' }]
    },
    {
      id: 'claude',
      icon: 'sparkle',
      title: 'Fråga Claude',
      body: 'Ställ frågor om budget, sparande eller pension och få svar utifrån dina egna siffror. Kräver en egen API-nyckel från Anthropic och är helt valfritt.',
      optional: true,
      done: st(!!data?.settings.assistant?.enabled),
      actions: [{ label: 'Fråga Claude', to: '/fraga' }]
    }
  ]
}

function StepCard({ step, n }: { step: Step; n: number }) {
  const nav = useNavigate()
  return (
    <li className="flex gap-4 border-b border-line px-5 py-4 last:border-b-0">
      <span
        aria-hidden="true"
        className="mt-0.5 flex h-7 w-7 flex-none items-center justify-center rounded-full text-[13px] font-semibold"
        style={step.done ? { background: 'var(--posSoft)', color: 'var(--pos)' } : { background: 'var(--accentSoft)', color: 'var(--accent)' }}
      >
        {step.done ? <Icon name="check" size={14} stroke={2.4} /> : n}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex items-center gap-2">
          <Icon name={step.icon} size={15} className="text-text2" />
          <h3 className="m-0 text-[14px] font-semibold">{step.title}</h3>
          {step.optional && <span className="rounded-full bg-surface2 px-2 py-px text-[11px] text-text3">Valfritt</span>}
          {step.done && <span className="sr-only">(klart)</span>}
        </div>
        <p className="m-0 max-w-[620px] text-[13px] leading-[1.55] text-text2">{step.body}</p>
        <div className="mt-1.5 flex flex-wrap gap-2">
          {step.actions.map((a) => (
            <Button key={a.label} variant={a.primary && !step.done ? 'primary' : 'default'} onClick={() => (a.run ? a.run() : a.to && nav(a.to))}>
              {a.label}
            </Button>
          ))}
        </div>
      </div>
    </li>
  )
}

/* ---------- Vanliga frågor ---------- */

interface Faq {
  q: string
  a: ReactNode
  /** Extra sökord. */
  k?: string
}

const FAQ: { group: string; items: Faq[] }[] = [
  {
    group: 'Data och säkerhet',
    items: [
      {
        q: 'Var sparas mina uppgifter?',
        a: (
          <>
            Bara på din Mac, i <code>~/Library/Application Support/Saldo</code>. Det finns inget konto i molnet och Saldo har ingen egen server. Varje användare har en egen fil.
          </>
        )
      },
      {
        q: 'Är datan krypterad?',
        a: 'Ja. Allt Saldo sparar – transaktioner, pensioner, användarlistan och nycklar – krypteras med AES-256. Nyckeln ligger i macOS nyckelring och är knuten till appen. Om nyckelringen inte går att använda vägrar Saldo att spara något okrypterat.',
        k: 'kryptering nyckelring keychain aes'
      },
      {
        q: 'Skickas min data någonstans?',
        a: (
          <>
            Bara när du själv använder en tjänst: banken (via Enable Banking) när du synkar, minPension när du hämtar pensionen, och Anthropic om du använder Fråga Claude. Inget annat skickas, och Saldo samlar ingen statistik om hur appen används.
          </>
        ),
        k: 'integritet gdpr statistik spårning'
      },
      {
        q: 'Hur fungerar låset med Touch ID?',
        a: 'Slå på "Lås med Touch ID" under Inställningar → Säkerhet. Saldo låses då när appen öppnas, efter den inaktivitetstid du väljer, när skärmen låses och vid viloläge. Låst Saldo visar inga belopp och datan dekrypteras först efter Touch ID. Utan Touch ID på datorn kan låset inte skydda mot någon som använder ditt inloggade macOS-konto – då är macOS-lösenordet skyddet.',
        k: 'lås låsa touch id inaktivitet'
      },
      {
        q: 'Vad gör "Lås privata delar"?',
        a: 'Det döljer allt utom den gemensamma ekonomin, till exempel när du visar avräkningen för någon du bor med. Lås med ⌘L eller knappen i sidofältet; det krävs Touch ID för att låsa upp igen. Låsta delar delas aldrig med Claude.',
        k: 'privat dölj gemensam ⌘L'
      },
      {
        q: 'Hur säkerhetskopierar jag?',
        a: 'Time Machine fungerar bra: Saldos filer är krypterade även i kopian. Vid flytt till en ny Mac behöver nyckelringen följa med (Flyttassistenten gör det), annars går datan inte att läsa. Du kan också exportera all data under Inställningar → Säkerhetskopior och export. Den filen är okrypterad – förvara den säkert och radera den när den inte behövs.',
        k: 'backup säkerhetskopia time machine flytta ny dator export återställ'
      },
      {
        q: 'Kan jag dölja beloppen tillfälligt?',
        a: 'Ja, ⌘⇧H döljer eller visar alla belopp, till exempel om någon tittar över axeln eller när du delar skärmen.',
        k: 'dölj belopp skärmdelning'
      }
    ]
  },
  {
    group: 'Bank och import',
    items: [
      {
        q: 'Hur kopplar jag banken?',
        a: 'Saldo hämtar transaktioner via Enable Banking, en licensierad tjänst för öppen bankdata. Första gången behöver du ett applikations-id och en nyckelfil (.pem) från Enable Banking, som du lägger in under Inställningar → Bankdata. Sedan väljer du bank under Konton och loggar in med BankID i bankens eget fönster.',
        k: 'enable banking bankid psd2 koppla'
      },
      {
        q: 'Varför måste kopplingen förnyas?',
        a: 'Bankerna ger samtycke för en begränsad tid, oftast upp till 180 dagar. Saldo påminner innan det går ut (det kan du ställa in under Bankdata). Förnya under Konton – det tar en minut med BankID och inga transaktioner försvinner.',
        k: 'samtycke förnya gått ut 180 dagar'
      },
      {
        q: 'Vilka filer kan jag importera?',
        a: 'CSV och Excel från de flesta svenska banker och kortföretag, och PDF-kontoutdrag. Saldo känner igen kolumnerna och kommer ihåg formatet till nästa gång. Transaktioner som redan finns hoppas över, så det gör inget att filerna överlappar.',
        k: 'csv excel pdf amex kort fil dubbletter'
      },
      {
        q: 'Jag importerade fel fil – hur tar jag bort den?',
        a: 'Under Import finns en lista med tidigare importer. Där kan du ta bort en import och alla transaktioner som kom från den. Ångra med ⌘Z direkt efteråt om du ångrar dig.',
        k: 'ta bort import fel fil ångra'
      },
      {
        q: 'Hur ofta synkas banken?',
        a: 'Så ofta du väljer under Inställningar → Bankdata → Synka automatiskt, medan Saldo är öppet. Du kan alltid synka direkt med knappen uppe till höger.',
        k: 'synk uppdatera automatiskt'
      }
    ]
  },
  {
    group: 'Kategorier',
    items: [
      {
        q: 'Hur kategoriserar Saldo?',
        a: 'Med regler (till exempel "ICA → Livsmedel"), inlärning från tidigare val och liknande transaktioner. Det som är osäkert hamnar i Att granska i stället för att gissas fel.',
        k: 'regler inlärning automatiskt'
      },
      {
        q: 'Kan jag ändra kategorierna?',
        a: 'Ja. Under Kategorier skapar du egna kategorier (⌘⇧N) och redigerar reglerna. Ändrar du kategori på en transaktion föreslår Saldo att göra samma sak för liknande.',
        k: 'egen kategori skapa regel ändra'
      },
      {
        q: 'Räknas överföringar mellan mina konton som utgifter?',
        a: 'Nej, överföringar mellan egna konton känns igen och räknas varken som inkomst eller utgift. Du kan dölja dem helt i transaktionslistorna under Inställningar.',
        k: 'överföring egna konton sparkonto'
      }
    ]
  },
  {
    group: 'Pension',
    items: [
      {
        q: 'Varifrån kommer pensionsuppgifterna?',
        a: 'Från minPension, där du loggar in med BankID i ett eget fönster i Saldo. Saldo läser av allmän pension, tjänstepension och privat sparande och sparar dem krypterat hos dig.',
        k: 'minpension hämta bankid'
      },
      {
        q: 'Hur säkra är prognoserna?',
        a: 'De är beräkningar utifrån dina uppgifter och antaganden om avkastning, lön och skatt (din kommun och eventuell kyrkoavgift). Verkligheten blir annorlunda. Använd dem för att jämföra scenarier, inte som exakta belopp – och se dem inte som finansiell rådgivning.',
        k: 'prognos simulering skatt avkastning råd'
      },
      {
        q: 'Kan fler i hushållet ta ut lön från mitt företag i pensionsplanen?',
        a: 'Ja. Under Planera, Eget företag, Uttag till hushållet: tryck på Lägg till person som tar ut lön och ange namn och bruttolön. Lönen tas från bolagets kassa med arbetsgivaravgift och beskattas för var och en, och nettot räknas in i hushållets inkomst. Utgifterna i planen gäller hela hushållet. Ta bort en person med papperskorgen.',
        k: 'pension lön partner familj hushåll bolag flera personer'
      }
    ]
  },
  {
    group: 'Gemensam ekonomi',
    items: [
      {
        q: 'Hur fungerar fördelningen?',
        a: 'Ni väljer per kategori om kostnaden delas efter inkomst, 50/50 eller bärs av en av er. Saldo jämför det med vem som faktiskt betalade och räknar ut vem som ska föra över hur mycket varje månad.',
        k: 'fördelning avräkning inkomst 50/50 swish'
      },
      {
        q: 'Ser den jag bor med mina privata utgifter?',
        a: 'Nej, inte om du låser de privata delarna (⌘L) innan ni tittar tillsammans. Då visas bara den gemensamma ekonomin tills du låser upp med Touch ID.',
        k: 'privat sambo partner'
      }
    ]
  },
  {
    group: 'Fråga Claude',
    items: [
      {
        q: 'Vad skickas till Claude?',
        a: 'Din fråga och de uppgifter Claude behöver för att svara, till exempel summor per kategori. Det skickas till Anthropic bara när du ställer en fråga. Låsta delar skickas aldrig. Anthropic hanterar det som skickas enligt sina villkor för API:t.',
        k: 'anthropic ai integritet'
      },
      {
        q: 'Behöver jag ett konto?',
        a: 'Ja, en egen API-nyckel från Anthropic (console.anthropic.com). Lägg in den under Fråga Claude. Nyckeln sparas krypterad och används bara från Saldo på din Mac. Du betalar Anthropic direkt för användningen.',
        k: 'api-nyckel nyckel kostnad'
      }
    ]
  },
  {
    group: 'Övrigt',
    items: [
      {
        q: 'Kan flera använda Saldo på samma Mac?',
        a: 'Ja. Varje användare har egen krypterad data och egna inställningar. Byt användare genom att klicka på namnet högst upp i sidofältet.',
        k: 'användare flera byta familj'
      },
      {
        q: 'Kan jag prova utan mina egna uppgifter?',
        a: 'Ja, öppna demoanvändaren från startskärmen. Den innehåller påhittad data som du kan ändra fritt.',
        k: 'demo testa exempel'
      },
      {
        q: 'Hur börjar jag om från början?',
        a: 'Under Inställningar → Data kan du rensa all data, och under Inställningar → Användare kan du ta bort användaren helt. Det går inte att ångra, så exportera först om du vill spara något.',
        k: 'rensa radera nollställ börja om'
      }
    ]
  }
]

const textOf = (n: ReactNode): string =>
  typeof n === 'string' || typeof n === 'number' ? String(n) : Array.isArray(n) ? n.map(textOf).join(' ') : n && typeof n === 'object' && 'props' in n ? textOf((n as { props: { children?: ReactNode } }).props.children) : ''

function FaqItem({ f, open }: { f: Faq; open: boolean }) {
  return (
    <details open={open || undefined} className="group border-b border-line last:border-b-0">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-3.5 text-[14px] font-medium hover:bg-surface2 [&::-webkit-details-marker]:hidden">
        <span className="flex-1">{f.q}</span>
        <span aria-hidden="true" className="text-text3 transition-transform group-open:rotate-90">
          ›
        </span>
      </summary>
      <div className="max-w-[680px] px-5 pb-4 text-[13px] leading-[1.6] text-text2">{f.a}</div>
    </details>
  )
}

const SHORTCUTS: [string, string][] = [
  ['⌘K', 'Sök eller kör kommando'],
  ['⌘I', 'Importera fil'],
  ['⌘Z', 'Ångra'],
  ['⌘⇧H', 'Dölj eller visa belopp'],
  ['⌘L', 'Lås privata delar'],
  ['⌘⇧N', 'Ny kategori'],
  ['⌘,', 'Inställningar'],
  ['⌘?', 'Hjälp'],
  ['1–9', 'Välj kategori i Att granska'],
  ['esc', 'Stäng dialog eller film']
]

export function Hjalp() {
  const steps = useSteps()
  const required = steps.filter((s) => !s.optional && s.done !== null)
  const done = required.filter((s) => s.done).length
  const [q, setQ] = useState('')
  const needle = q.trim().toLowerCase()
  const groups = useMemo(
    () =>
      FAQ.map((g) => ({ ...g, items: needle ? g.items.filter((f) => `${f.q} ${textOf(f.a)} ${f.k ?? ''} ${g.group}`.toLowerCase().includes(needle)) : g.items })).filter((g) => g.items.length),
    [needle]
  )
  const hits = groups.reduce((a, g) => a + g.items.length, 0)

  return (
    <>
      <Topbar title="Hjälp" />
      <main className="flex-1 overflow-auto px-7 pb-10 pt-5">
        <div className="mx-auto flex max-w-[820px] flex-col gap-8">
          <section aria-labelledby="h-start">
            <div className="mb-3 flex items-end gap-4">
              <div className="flex-1">
                <h2 id="h-start" className="m-0 text-[18px] font-[650]">
                  Kom igång
                </h2>
                <p className="m-0 mt-1 text-[13px] text-text2">Några steg för att få ut det mesta av Saldo. Stegen bockas av när du har gjort dem.</p>
              </div>
              {required.length > 0 && (
                <div className="flex w-[180px] flex-col items-end gap-1.5">
                  <span className="num text-[12.5px] text-text2">
                    {done} av {required.length} klara
                  </span>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface2" role="progressbar" aria-label="Kom igång" aria-valuemin={0} aria-valuemax={required.length} aria-valuenow={done}>
                    <div className="h-full rounded-full bg-pos transition-[width]" style={{ width: `${(done / required.length) * 100}%` }} />
                  </div>
                </div>
              )}
            </div>
            <ol className="card m-0 list-none p-0">
              {steps.map((s, i) => (
                <StepCard key={s.id} step={s} n={i + 1} />
              ))}
            </ol>
          </section>

          <section aria-labelledby="h-faq">
            <div className="mb-3 flex items-end gap-4">
              <div className="flex-1">
                <h2 id="h-faq" className="m-0 text-[18px] font-[650]">
                  Vanliga frågor
                </h2>
                <p className="m-0 mt-1 text-[13px] text-text2">Om säkerhet, bankkoppling, import, pension och gemensam ekonomi.</p>
              </div>
              <label className="flex h-8 w-[260px] items-center gap-2 rounded-md border border-line bg-surface px-2.5 text-text3 focus-within:border-accent">
                <Icon name="search" size={14} stroke={2} />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Sök bland frågorna" aria-label="Sök bland frågorna" className="min-w-0 flex-1 border-0 bg-transparent text-[13px] text-text outline-none" />
              </label>
            </div>
            {hits === 0 ? (
              <div className="card px-5 py-8 text-center text-[13px] text-text2">
                Inga frågor matchar "{q}". Prova ett annat ord, eller <Link to="/fraga">fråga Claude</Link>.
              </div>
            ) : (
              <div className="flex flex-col gap-5">
                {groups.map((g) => (
                  <div key={g.group}>
                    <h3 className="mb-2 mt-0 text-[13px] font-semibold text-text2">{g.group}</h3>
                    <div className="card overflow-hidden">
                      {g.items.map((f) => (
                        <FaqItem key={f.q} f={f} open={!!needle && hits <= 3} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section aria-labelledby="h-keys">
            <h2 id="h-keys" className="mb-3 mt-0 text-[18px] font-[650]">
              Kortkommandon
            </h2>
            <div className="card grid grid-cols-2 gap-x-8 px-5 py-2">
              {SHORTCUTS.map(([k, label]) => (
                <div key={k} className="flex items-center justify-between border-b border-line py-2.5 text-[13px] [&:nth-last-child(-n+2)]:border-b-0">
                  <span className="text-text2">{label}</span>
                  <kbd>{k}</kbd>
                </div>
              ))}
            </div>
          </section>
        </div>
      </main>
    </>
  )
}
