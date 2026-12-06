import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Icon, type IconName } from '@/components/ui/icon'
import { PALETTE } from '@/lib/palette'
import introAudioUrl from './intro-ljud.ogg?url'

/**
 * Introduktionsfilm: en animerad genomgång av Saldos funktioner och hur man kommer igång. Spelas som en
 * video (paus, kapitel, hoppa över) men ritas i appen, så den följer temat och blir skarp på alla skärmar.
 * Alla scener räknas fram ur tiden t, så att paus och hopp mellan kapitel alltid visar rätt bild.
 * Siffrorna i filmen är påhittade.
 */

/* ---------- Animationshjälp ---------- */

const clamp = (x: number) => Math.max(0, Math.min(1, x))
const ease = (x: number) => 1 - Math.pow(1 - clamp(x), 3)
/** 0–1 mellan start och start + dur (ms), mjukt in. */
const at = (t: number, start: number, dur = 600) => ease((t - start) / dur)
/** Tona in och glid upp. */
const rise = (t: number, start: number, dur = 700, y = 18): CSSProperties => {
  const k = at(t, start, dur)
  return { opacity: k, transform: `translateY(${(1 - k) * y}px)` }
}
const pop = (t: number, start: number, dur = 450): CSSProperties => {
  const k = at(t, start, dur)
  return { opacity: k, transform: `scale(${0.85 + 0.15 * k})` }
}
const kr = (n: number) => `${Math.round(n).toLocaleString('sv-SE').replace(/-/g, '−')} kr`
const count = (t: number, start: number, dur: number, to: number) => to * at(t, start, dur)
/** Som at() men med en liten översväng, för saker som studsar på plats. */
const back = (t: number, start: number, dur = 600) => {
  const x = clamp((t - start) / dur)
  const c = 1.9
  return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2)
}

const SERIF = 'ui-serif, "New York", "Iowan Old Style", Georgia, serif'

/* ---------- Byggstenar ---------- */

function Split({ t, eyebrow, title, body, children, flip = false }: { t: number; eyebrow: string; title: ReactNode; body: ReactNode; children: ReactNode; flip?: boolean }) {
  return (
    <div className={`flex h-full items-center gap-16 px-[96px] ${flip ? 'flex-row-reverse' : ''}`}>
      <div className="flex w-[430px] flex-none flex-col gap-5">
        <div style={rise(t, 150)} className="text-[15px] font-semibold uppercase tracking-[.12em] text-accent">
          {eyebrow}
        </div>
        <h2 style={{ ...rise(t, 350, 800, 24), fontFamily: SERIF }} className="m-0 text-[52px] font-normal leading-[1.08] tracking-[-.01em] text-text">
          {title}
        </h2>
        <p style={rise(t, 750, 800)} className="m-0 text-[20px] leading-[1.5] text-text2">
          {body}
        </p>
      </div>
      <div className="relative flex h-[520px] flex-1 items-center justify-center" style={rise(t, 500, 900, 30)}>
        {children}
      </div>
    </div>
  )
}

function Window({ title, children, className = '', style }: { title: string; children: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <div className={`overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_24px_60px_-20px_rgba(0,0,0,.25)] ${className}`} style={style}>
      <div className="flex h-10 items-center gap-2 border-b border-line px-4">
        {['#FF5F57', '#FEBC2E', '#28C840'].map((c) => (
          <span key={c} className="h-3 w-3 rounded-full" style={{ background: c }} />
        ))}
        <span className="ml-3 text-[14px] font-semibold text-text">{title}</span>
      </div>
      {children}
    </div>
  )
}

function Chip({ color, children, style }: { color: string; children: ReactNode; style?: CSSProperties }) {
  return (
    <span className="inline-flex h-7 items-center gap-2 whitespace-nowrap rounded-full border border-line bg-surface2 px-3 text-[13px] text-text" style={style}>
      <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: color }} />
      {children}
    </span>
  )
}

/* ---------- Scenerna ---------- */

const TX = [
  { d: 'ICA Maxi Haninge', a: -842, cat: 'Livsmedel', c: PALETTE[0] },
  { d: 'Lön Exempelbolaget AB', a: 32400, cat: 'Lön', c: PALETTE[4] },
  { d: 'Spotify', a: -129, cat: 'Nöje', c: PALETTE[6] },
  { d: 'SL Access', a: -970, cat: 'Transport', c: PALETTE[2] },
  { d: 'Vattenfall', a: -612, cat: 'Boende', c: PALETTE[1] },
  { d: 'Restaurang Prinsen', a: -486, cat: 'Restaurang', c: PALETTE[3] }
]

function Opening({ t }: { t: number }) {
  const k = at(t, 100, 1100)
  return (
    <div className="flex h-full flex-col items-center justify-center gap-7 text-center">
      <div style={{ opacity: k, transform: `scale(${0.6 + 0.4 * k}) rotate(${(1 - k) * -8}deg)` }}>
        <div aria-hidden="true" className="flex h-[112px] w-[112px] items-end justify-center gap-[11px] rounded-[28px] bg-accent pb-[26px]">
          {[26, 43, 60].map((h, j) => (
            <span key={h} className="w-[12px] rounded-[3px] bg-accent-text" style={{ height: h * at(t, 500 + j * 150, 700) }} />
          ))}
        </div>
      </div>
      <h1 style={{ ...rise(t, 700, 900, 24), fontFamily: SERIF }} className="m-0 text-[96px] font-normal leading-none tracking-[-.02em] text-text">
        Saldo
      </h1>
      <p style={rise(t, 1400, 900)} className="m-0 text-[26px] text-text2">
        Hela din ekonomi och din pension, på din Mac.
      </p>
      <div className="mt-2 flex gap-3">
        {['Privatekonomi', 'Pension', 'Gemensam ekonomi', 'Fråga Claude'].map((x, i) => (
          <span key={x} style={pop(t, 2400 + i * 180)} className="rounded-full bg-accent-soft px-4 py-1.5 text-[16px] font-medium text-accent">
            {x}
          </span>
        ))}
      </div>
    </div>
  )
}

function Start({ t }: { t: number }) {
  const fly = at(t, 1300, 1000)
  const drop = at(t, 2300, 300)
  return (
    <Split
      t={t}
      eyebrow="Kom igång"
      title="Börja med dina konton"
      body="Koppla banken med BankID, eller släpp in en fil från banken eller kortet – CSV, Excel eller PDF. Saldo känner igen formatet och hoppar över dubbletter."
    >
      <Window title="Import" className="w-[560px]">
        <div className="relative p-5">
          <div className="flex h-[92px] items-center justify-center gap-3 rounded-xl border-2 border-dashed text-[15px] text-text2" style={{ borderColor: drop > 0 && drop < 1 ? 'var(--accent)' : 'var(--line)', background: drop > 0 && drop < 1 ? 'var(--accentSoft)' : 'transparent' }}>
            <Icon name="drop" size={20} /> Släpp en fil här
          </div>
          {/* Filen som flyger in */}
          <div
            className="absolute left-1/2 top-[22px] flex h-[64px] w-[52px] items-end justify-center rounded-md border border-line bg-surface pb-1.5 text-[11px] font-bold text-pos shadow-lg"
            style={{ opacity: fly > 0 && drop < 1 ? 1 : 0, transform: `translate(${-26 + (1 - fly) * 260}px, ${(1 - fly) * -150}px) rotate(${(1 - fly) * 18}deg)` }}
          >
            CSV
          </div>
          <div className="mt-4 flex flex-col">
            {TX.slice(0, 5).map((x, i) => (
              <div key={x.d} style={rise(t, 2600 + i * 220, 500, 10)} className="flex items-center gap-3 border-b border-line py-2.5 text-[15px] last:border-b-0">
                <span className="w-[56px] text-[13px] text-text3">{`${12 - i} nov`}</span>
                <span className="flex-1 text-text">{x.d}</span>
                <span className={`tabular-nums ${x.a > 0 ? 'text-pos' : 'text-text'}`}>{kr(x.a)}</span>
              </div>
            ))}
          </div>
        </div>
      </Window>
      <div style={pop(t, 4200)} className="absolute -right-2 top-[40px] flex items-center gap-2.5 rounded-xl border border-line bg-surface px-4 py-3 shadow-lg">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-[12px] font-bold text-accent-text">ID</span>
        <div className="text-[13px] leading-tight">
          <div className="font-semibold text-text">Bank kopplad</div>
          <div className="text-text3">Synkas automatiskt</div>
        </div>
      </div>
    </Split>
  )
}

function Sorting({ t }: { t: number }) {
  const left = Math.max(0, 4 - Math.floor(Math.max(0, t - 3800) / 600))
  return (
    <Split
      t={t}
      flip
      eyebrow="Kategorier"
      title="Saldo sorterar åt dig"
      body="Regler och inlärning sätter kategori på transaktionerna. Det som är osäkert hamnar i Att granska, och Saldo lär sig av dina val."
    >
      <Window title="Transaktioner" className="w-[600px]">
        <div className="flex flex-col px-5 py-2">
          {TX.map((x, i) => (
            <div key={x.d} className="flex h-[52px] items-center gap-3 border-b border-line text-[15px] last:border-b-0">
              <span className="flex-1 text-text">{x.d}</span>
              <span className="w-[150px]">
                <Chip color={x.c} style={pop(t, 1300 + i * 380)}>
                  {x.cat}
                </Chip>
              </span>
              <span className={`w-[110px] text-right tabular-nums ${x.a > 0 ? 'text-pos' : 'text-text'}`}>{kr(x.a)}</span>
            </div>
          ))}
        </div>
      </Window>
      <div style={pop(t, 3400)} className="absolute -left-4 bottom-[40px] flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 shadow-lg">
        <Icon name="inbox" size={20} />
        <span className="text-[15px] text-text">Att granska</span>
        <span className="flex h-6 min-w-6 items-center justify-center rounded-full px-2 text-[13px] font-semibold tabular-nums" style={{ background: left ? 'var(--accent)' : 'var(--posSoft)', color: left ? 'var(--accentText)' : 'var(--pos)' }}>
          {left || <Icon name="check" size={13} stroke={2.4} />}
        </span>
      </div>
    </Split>
  )
}

function Insight({ t }: { t: number }) {
  const months = ['jun', 'jul', 'aug', 'sep', 'okt', 'nov']
  const inc = [41, 43, 41, 44, 44, 45]
  const exp = [34, 39, 31, 33, 36, 32]
  const cats = [
    { n: 'Boende', v: 11800, c: PALETTE[1] },
    { n: 'Livsmedel', v: 6400, c: PALETTE[0] },
    { n: 'Transport', v: 2900, c: PALETTE[2] },
    { n: 'Restaurang', v: 2300, c: PALETTE[3] },
    { n: 'Nöje', v: 1500, c: PALETTE[6] }
  ]
  return (
    <Split t={t} eyebrow="Översikt och analys" title="Se vart pengarna tar vägen" body="Inkomster, utgifter och sparande månad för månad. Klicka dig ner till kategorier, handlare och enskilda köp, och jämför med tidigare månader.">
      <div className="flex w-[620px] flex-col gap-4">
        <Window title="Översikt">
          <div className="flex items-end gap-5 px-6 pb-4 pt-6">
            <div className="flex flex-col gap-1 pb-1 pr-2">
              <span className="text-[13px] text-text3">Sparat i november</span>
              <span className="text-[32px] font-semibold tabular-nums text-pos">{kr(count(t, 1200, 1600, 13100))}</span>
              <span className="text-[13px] text-text3">29 % av inkomsten</span>
            </div>
            <div className="flex h-[150px] flex-1 items-end justify-between">
              {months.map((m, i) => (
                <div key={m} className="flex flex-col items-center gap-1.5">
                  <div className="flex h-[124px] items-end gap-1">
                    <span className="w-3.5 rounded-t-[3px] bg-pos" style={{ height: inc[i] * 2.6 * at(t, 1000 + i * 120, 900) }} />
                    <span className="w-3.5 rounded-t-[3px]" style={{ height: exp[i] * 2.6 * at(t, 1100 + i * 120, 900), background: PALETTE[9] }} />
                  </div>
                  <span className="text-[12px] text-text3">{m}</span>
                </div>
              ))}
            </div>
          </div>
        </Window>
        <Window title="Analys · utgifter per kategori" style={rise(t, 2600, 700, 20)}>
          <div className="flex flex-col gap-2.5 px-6 py-4">
            {cats.map((c, i) => (
              <div key={c.n} className="flex items-center gap-3 text-[14px]">
                <span className="w-[96px] text-text">{c.n}</span>
                <div className="h-3 flex-1 overflow-hidden rounded-full bg-surface2">
                  <div className="h-full rounded-full" style={{ width: `${(c.v / 11800) * 100 * at(t, 2900 + i * 150, 900)}%`, background: c.c }} />
                </div>
                <span className="w-[84px] text-right tabular-nums text-text2">{kr(c.v)}</span>
              </div>
            ))}
          </div>
        </Window>
      </div>
    </Split>
  )
}

function Pension({ t }: { t: number }) {
  // Förmögenhet från 40 till 90 år: växer, toppar när man slutar jobba vid 62 och tas sedan ut.
  const pts = Array.from({ length: 51 }, (_, i) => {
    const a = 40 + i
    const v = a <= 62 ? 0.6 + Math.pow((a - 40) / 22, 1.4) * 4.6 : 5.2 - Math.pow((a - 62) / 28, 1.2) * 4.1
    return [i * 11, 230 - v * 38] as const
  })
  const path = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x},${y}`).join(' ')
  const draw = at(t, 1200, 2800)
  const buckets = [
    { n: 'Allmän pension', v: 1840000, c: '#2E7D8C' },
    { n: 'Tjänstepension', v: 1260000, c: '#D9822B' },
    { n: 'Privat sparande', v: 410000, c: '#8A5CC2' }
  ]
  return (
    <Split
      t={t}
      flip
      eyebrow="Pension"
      title="Planera för livet efter jobbet"
      body="Hämta dina pensioner från minPension med BankID. Jämför scenarier – när du kan sluta jobba, hur mycket du kan spendera och om pengarna räcker hela vägen."
    >
      <Window title="Pension · Planera" className="w-[620px]">
        <div className="flex gap-3 px-6 pt-5">
          {buckets.map((b, i) => (
            <div key={b.n} style={rise(t, 900 + i * 200, 600, 10)} className="flex-1 rounded-xl bg-surface2 px-3.5 py-2.5">
              <div className="flex items-center gap-1.5 text-[12px] text-text3">
                <span className="h-2 w-2 rounded-full" style={{ background: b.c }} />
                {b.n}
              </div>
              <div className="text-[19px] font-semibold tabular-nums text-text">{(count(t, 1000, 2000, b.v) / 1e6).toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mn</div>
            </div>
          ))}
        </div>
        <svg viewBox="-28 0 606 262" className="block w-full px-2 pb-2">
          {[0, 1, 2, 3].map((i) => (
            <line key={i} x1="0" x2="550" y1={40 + i * 60} y2={40 + i * 60} stroke="var(--line)" />
          ))}
          <path d={`${path} L550,230 L0,230 Z`} fill="var(--accent)" opacity={0.12 * draw} />
          <path d={path} fill="none" stroke="var(--accent)" strokeWidth="3.5" strokeLinecap="round" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - draw} />
          <g style={{ opacity: at(t, 2600, 500) }}>
            <line x1={22 * 11} x2={22 * 11} y1="20" y2="230" stroke="var(--text3)" strokeDasharray="4 4" />
            <rect x={22 * 11 - 66} y="6" width="132" height="26" rx="13" fill="var(--surface)" stroke="var(--line)" />
            <text x={22 * 11} y="24" textAnchor="middle" fontSize="13" fill="var(--text)">
              Slutar jobba vid 62
            </text>
          </g>
          {[40, 50, 60, 70, 80, 90].map((a) => (
            <text key={a} x={(a - 40) * 11} y="252" textAnchor="middle" fontSize="12" fill="var(--text3)">
              {a} år
            </text>
          ))}
        </svg>
      </Window>
      <div style={pop(t, 4300)} className="absolute -right-3 top-[36px] flex items-center gap-2.5 rounded-xl border border-line bg-surface px-4 py-3 shadow-lg">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-pos-soft text-pos">
          <Icon name="check" size={15} stroke={2.4} />
        </span>
        <span className="text-[14px] text-text">Pengarna räcker till 90 år</span>
      </div>
    </Split>
  )
}

function Together({ t }: { t: number }) {
  const split = at(t, 1600, 1200)
  const costs = [
    { d: 'Hyra', a: 14200, who: 'Alex' },
    { d: 'Matkassen', a: 3850, who: 'Kim' },
    { d: 'El och bredband', a: 1140, who: 'Alex' },
    { d: 'Soffa (50/50)', a: 6000, who: 'Kim' }
  ]
  return (
    <Split t={t} eyebrow="Gemensam ekonomi" title="Dela kostnaderna rättvist" body="Bor ni ihop? Saldo fördelar de gemensamma kostnaderna efter era inkomster, 50/50 eller på en av er – och räknar ut vem som ska betala vem varje månad.">
      <Window title="Gemensamt · Avräkning" className="w-[600px]">
        <div className="flex flex-col gap-5 px-6 py-5">
          <div className="flex items-center gap-4">
            {[
              { n: 'Alex', i: 'A', c: PALETTE[0], inc: 36000 },
              { n: 'Kim', i: 'K', c: PALETTE[3], inc: 24000 }
            ].map((p, i) => (
              <div key={p.n} style={rise(t, 700 + i * 200, 600, 10)} className="flex flex-1 items-center gap-3 rounded-xl bg-surface2 px-4 py-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-full text-[16px] font-semibold text-white" style={{ background: p.c }}>
                  {p.i}
                </span>
                <div className="leading-tight">
                  <div className="text-[15px] font-semibold text-text">{p.n}</div>
                  <div className="text-[13px] tabular-nums text-text3">{kr(p.inc)} efter skatt</div>
                </div>
              </div>
            ))}
          </div>
          <div>
            <div className="mb-1.5 flex justify-between text-[13px] text-text2">
              <span>Alex bär {Math.round(60 * split)} %</span>
              <span>Kim bär {Math.round(40 * split)} %</span>
            </div>
            <div className="flex h-4 overflow-hidden rounded-full bg-surface2">
              <div style={{ width: `${60 * split}%`, background: PALETTE[0] }} />
              <div className="ml-auto" style={{ width: `${40 * split}%`, background: PALETTE[3] }} />
            </div>
          </div>
          <div className="flex flex-col">
            {costs.map((c, i) => (
              <div key={c.d} style={rise(t, 2400 + i * 200, 500, 8)} className="flex items-center gap-3 border-b border-line py-2 text-[14px] last:border-b-0">
                <span className="flex-1 text-text">{c.d}</span>
                <span className="text-[13px] text-text3">betalt av {c.who}</span>
                <span className="w-[100px] text-right tabular-nums text-text">{kr(c.a)}</span>
              </div>
            ))}
          </div>
        </div>
      </Window>
      <div style={pop(t, 4000)} className="absolute -left-2 bottom-[34px] rounded-xl bg-accent px-5 py-3 text-[16px] font-semibold text-accent-text shadow-lg">
        Kim betalar 826 kr till Alex
      </div>
    </Split>
  )
}

function AskClaude({ t }: { t: number }) {
  const q = 'Var kan jag spara 2 000 kr i månaden?'
  const typed = q.slice(0, Math.floor(Math.max(0, t - 900) / 45))
  const answer = [
    'Utifrån dina senaste fyra månader finns tre tydliga poster:',
    '• Restaurang: 2 300 kr/mån, 900 kr över ditt snitt i våras',
    '• Tre streamingtjänster för 387 kr/mån – du använder mest en',
    '• Bilförsäkringen kan troligen sänkas med 300–400 kr/mån'
  ].join('\n')
  const shown = answer.slice(0, Math.floor(Math.max(0, t - 4300) / 16))
  return (
    <Split
      t={t}
      flip
      eyebrow="Fråga Claude"
      title="Fråga om din ekonomi"
      body="Ställ frågor om budget, sparande eller pension och få svar utifrån dina egna siffror. Helt valfritt – du väljer om Claude ska användas, och låsta delar delas aldrig."
    >
      <Window title="Fråga Claude" className="w-[600px]">
        <div className="flex h-[400px] flex-col gap-4 px-6 py-5">
          {typed.length > 0 && (
            <div className="self-end rounded-2xl rounded-br-md bg-accent px-4 py-2.5 text-[15px] text-accent-text">
              {typed}
              {typed.length < q.length && <span className="ml-0.5 inline-block h-4 w-[2px] translate-y-[2px] bg-accent-text" />}
            </div>
          )}
          <div className="flex gap-3" style={rise(t, 2900, 500, 8)}>
            <span className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-accent-soft text-accent">
              <Icon name="sparkle" size={16} />
            </span>
            <div className="flex flex-1 flex-col gap-3 pt-0.5">
              <div className="flex flex-wrap gap-2">
                {['Läser översikten', 'Letar återkommande kostnader'].map((x, i) => (
                  <span key={x} style={pop(t, 3100 + i * 500)} className="chip text-[13px] text-text2">
                    {t > 3900 + i * 400 ? <Icon name="check" size={12} /> : <span className="spinner" style={{ width: 10, height: 10 }} />}
                    {x}
                  </span>
                ))}
              </div>
              <div className="whitespace-pre-line text-[15px] leading-[1.6] text-text">{shown}</div>
            </div>
          </div>
        </div>
      </Window>
    </Split>
  )
}

function Safety({ t }: { t: number }) {
  const scan = at(t, 1200, 1600)
  const items: [IconName, string, string][] = [
    ['lock', 'Krypterad på din Mac', 'Datan sparas krypterad med nyckelringen. Inget konto i molnet.'],
    ['fingerprint', 'Touch ID', 'Lås appen när den startar och efter en stunds inaktivitet.'],
    ['people', 'Lås privata delar', 'Visa bara den gemensamma ekonomin när någon annan tittar.']
  ]
  return (
    <Split t={t} eyebrow="Säkerhet" title="Dina pengar, din data" body="Saldo körs på din dator. Bankuppgifter och nycklar stannar där, och du bestämmer själv vad som visas och delas.">
      <div className="flex w-[560px] flex-col items-center gap-7">
        <div className="relative flex h-[150px] w-[150px] items-center justify-center rounded-[36px] bg-accent-soft text-accent" style={pop(t, 600, 600)}>
          <Icon name="fingerprint" size={132} stroke={1.2} />
          <div className="absolute inset-x-6 h-[3px] rounded-full bg-accent" style={{ top: `${18 + scan * 64}%`, opacity: scan > 0 && scan < 1 ? 0.8 : 0 }} />
          <span className="absolute -bottom-2 -right-2 flex h-11 w-11 items-center justify-center rounded-full bg-pos text-white shadow-lg" style={pop(t, 2900)}>
            <Icon name="check" size={22} stroke={2.6} />
          </span>
        </div>
        <div className="flex w-full flex-col gap-3">
          {items.map(([icon, title, sub], i) => (
            <div key={title} style={rise(t, 2200 + i * 300, 600, 12)} className="flex items-center gap-4 rounded-xl border border-line bg-surface px-5 py-3.5">
              <span className="flex h-9 w-9 flex-none items-center justify-center rounded-lg bg-surface2 text-accent">
                <Icon name={icon} size={18} />
              </span>
              <div className="leading-snug">
                <div className="text-[16px] font-semibold text-text">{title}</div>
                <div className="text-[14px] text-text2">{sub}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </Split>
  )
}

function Steps({ t, onDone }: { t: number; onDone: () => void }) {
  const steps: [IconName, string, string][] = [
    ['bank', 'Lägg till dina konton', 'Koppla banken under Konton, eller läs in en fil under Import.'],
    ['inbox', 'Granska kategorierna', 'Gå igenom Att granska en gång – sedan sköter Saldo det mesta.'],
    ['pie', 'Följ upp och planera', 'Hämta pensionen, starta den gemensamma ekonomin och fråga Claude.']
  ]
  return (
    <div className="flex h-full flex-col items-center justify-center gap-12 px-[96px]">
      <div className="flex flex-col items-center gap-4 text-center">
        <div style={rise(t, 150)} className="text-[15px] font-semibold uppercase tracking-[.12em] text-accent">
          Så kommer du igång
        </div>
        <h2 style={{ ...rise(t, 350, 800, 24), fontFamily: SERIF }} className="m-0 text-[56px] font-normal leading-none text-text">
          Tre steg till koll
        </h2>
      </div>
      <div className="flex gap-6">
        {steps.map(([icon, title, sub], i) => (
          <div key={title} style={rise(t, 900 + i * 350, 700, 24)} className="flex w-[330px] flex-col gap-3 rounded-2xl border border-line bg-surface px-6 py-6">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-accent text-[16px] font-semibold text-accent-text">{i + 1}</span>
              <Icon name={icon} size={22} className="text-accent" />
            </div>
            <div className="text-[21px] font-semibold text-text">{title}</div>
            <div className="text-[16px] leading-[1.5] text-text2">{sub}</div>
          </div>
        ))}
      </div>
      <button type="button" onClick={onDone} style={pop(t, 2600)} className="cursor-pointer rounded-xl border-0 bg-accent px-8 py-3.5 text-[18px] font-semibold text-accent-text hover:brightness-110">
        Sätt igång
      </button>
    </div>
  )
}

/** Avslutning: logotypen byggs upp, ringar och gnistor, ordet Saldo glider fram. */
function Outro({ t, onDone }: { t: number; onDone: () => void }) {
  const S = 168
  const tile = back(t, 150, 900)
  const word = at(t, 1700, 900)
  const shine = clamp((t - 1250) / 900)
  // Staplarna växer en i taget och gör en liten uppåtgående våg mot slutet (saldot som växer).
  const wave = (j: number) => 1 + 0.12 * Math.sin(Math.PI * clamp((t - 3900 - j * 140) / 520))
  const sparks = Array.from({ length: 14 }, (_, j) => {
    const a = (j / 14) * Math.PI * 2 + 0.4
    const k = clamp((t - 1050 - (j % 5) * 90) / 1500)
    const r = 70 + ease(k) * (150 + (j % 3) * 38)
    return { x: Math.cos(a) * r, y: Math.sin(a) * r * 0.82 - k * 26, o: k > 0 ? Math.sin(Math.PI * k) : 0, s: 5 + (j % 3) * 2.5 }
  })
  return (
    <div className="flex h-full flex-col items-center justify-center gap-9">
      <div className="flex items-center">
        <div className="relative" style={{ width: S, height: S }}>
          {[0, 1].map((j) => {
            const k = clamp((t - 950 - j * 260) / 1300)
            return <span key={j} aria-hidden="true" className="absolute inset-0 rounded-[44px] border-[3px] border-accent" style={{ opacity: k > 0 ? 0.55 * (1 - k) : 0, transform: `scale(${1 + ease(k) * (0.7 + j * 0.35)})` }} />
          })}
          {sparks.map((p, j) => (
            <span key={j} aria-hidden="true" className="absolute left-1/2 top-1/2 rounded-full bg-accent" style={{ width: p.s, height: p.s, opacity: p.o * 0.8, transform: `translate(${p.x - p.s / 2}px, ${p.y - p.s / 2}px)` }} />
          ))}
          <div
            aria-hidden="true"
            className="relative flex h-full w-full items-end justify-center overflow-hidden rounded-[44px] bg-accent shadow-[0_30px_70px_-24px_rgba(0,0,0,.45)]"
            style={{ gap: S * 0.115, paddingBottom: S * 0.23, opacity: clamp((t - 150) / 250), transform: `scale(${Math.max(0, tile)}) rotate(${(1 - clamp(tile)) * -14}deg)` }}
          >
            {[6, 10, 14].map((h, j) => (
              <span key={h} className="rounded-[5px] bg-accent-text" style={{ width: S * 0.115, height: ((h * S) / 26) * Math.max(0, back(t, 600 + j * 170, 650)) * wave(j), transformOrigin: 'bottom' }} />
            ))}
            <span className="pointer-events-none absolute inset-y-[-30%] w-[38%] rotate-[18deg] bg-gradient-to-r from-transparent via-white/45 to-transparent" style={{ left: `${-60 + shine * 190}%`, opacity: shine > 0 && shine < 1 ? 1 : 0 }} />
          </div>
        </div>
        <div className="overflow-hidden whitespace-nowrap" style={{ maxWidth: 360 * word, marginLeft: 40 * word }}>
          <span style={{ fontFamily: SERIF, opacity: word, transform: `translateX(${(1 - word) * -40}px)` }} className="block text-[120px] font-normal leading-none tracking-[-.02em] text-text">
            Saldo
          </span>
        </div>
      </div>
      <p style={rise(t, 2600, 800)} className="m-0 text-[26px] text-text2">
        Din ekonomi och din pension, på din Mac.
      </p>
      <button type="button" onClick={onDone} style={pop(t, 3300)} className="cursor-pointer rounded-xl border-0 bg-accent px-8 py-3.5 text-[18px] font-semibold text-accent-text hover:brightness-110">
        Sätt igång
      </button>
    </div>
  )
}

/* ---------- Ljud ---------- */

const MUTE_KEY = 'saldo.intro.muted'
const readMuted = () => {
  try {
    return localStorage.getItem(MUTE_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * Berättarröst och musik (en fil för hela filmen) följer filmens tid. Web Audio i stället för <audio>,
 * så att paus, kapitelhopp och omstart alltid hamnar exakt rätt i ljudet.
 */
function useIntroAudio(elapsedMs: number, playing: boolean, muted: boolean) {
  const ctx = useRef<AudioContext | null>(null)
  const buf = useRef<AudioBuffer | null>(null)
  const src = useRef<{ node: AudioBufferSourceNode; zero: number } | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (typeof AudioContext !== 'function') return
    const c = new AudioContext()
    ctx.current = c
    let alive = true
    fetch(introAudioUrl)
      .then((r) => r.arrayBuffer())
      .then((a) => c.decodeAudioData(a))
      .then((b) => {
        if (!alive) return
        buf.current = b
        setReady(true)
      })
      .catch(() => undefined) // Utan ljud spelas filmen ändå.
    return () => {
      alive = false
      src.current?.node.stop()
      src.current = null
      c.close().catch(() => undefined)
    }
  }, [])

  const stop = () => {
    try {
      src.current?.node.stop()
    } catch {
      /* redan stoppad */
    }
    src.current = null
  }

  useEffect(() => {
    const c = ctx.current
    const b = buf.current
    if (!c || !b || !ready) return
    const pos = elapsedMs / 1000
    if (!playing || muted || pos >= b.duration) return stop()
    // Ljudet startas om bara när det har kommit ur fas (hopp, paus, omstart) – annars får det spela.
    if (src.current && Math.abs(c.currentTime - src.current.zero - pos) < 0.25) return
    stop()
    if (c.state === 'suspended') c.resume().catch(() => undefined)
    const node = c.createBufferSource()
    node.buffer = b
    node.connect(c.destination)
    node.start(0, pos)
    src.current = { node, zero: c.currentTime - pos }
  }, [elapsedMs, playing, muted, ready])
}

/* ---------- Spelaren ---------- */

interface Scene {
  title: string
  dur: number
  render: (t: number, done: () => void) => ReactNode
}

export const SCENES: Scene[] = [
  { title: 'Välkommen', dur: 5500, render: (t) => <Opening t={t} /> },
  { title: 'Kom igång', dur: 8500, render: (t) => <Start t={t} /> },
  { title: 'Kategorier', dur: 8000, render: (t) => <Sorting t={t} /> },
  { title: 'Översikt och analys', dur: 8500, render: (t) => <Insight t={t} /> },
  { title: 'Pension', dur: 8500, render: (t) => <Pension t={t} /> },
  { title: 'Gemensam ekonomi', dur: 8500, render: (t) => <Together t={t} /> },
  { title: 'Fråga Claude', dur: 10000, render: (t) => <AskClaude t={t} /> },
  { title: 'Säkerhet', dur: 7500, render: (t) => <Safety t={t} /> },
  { title: 'Så kommer du igång', dur: 7000, render: (t, done) => <Steps t={t} onDone={done} /> },
  { title: 'Saldo', dur: 6000, render: (t, done) => <Outro t={t} onDone={done} /> }
]
const TOTAL = SCENES.reduce((a, s) => a + s.dur, 0)
const FADE = 450
const W = 1280
const H = 720

const mmss = (ms: number) => {
  const s = Math.floor(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function useReducedMotion() {
  const [r, setR] = useState(() => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    if (typeof matchMedia !== 'function') return
    const mq = matchMedia('(prefers-reduced-motion: reduce)')
    const h = () => setR(mq.matches)
    mq.addEventListener('change', h)
    return () => mq.removeEventListener('change', h)
  }, [])
  return r
}

/**
 * Introduktionen som helskärmslager. firstRun: visas efter att en ny användare skapats (knappen heter
 * ”Hoppa över”); annars startad för hand från startskärmen (”Stäng”).
 */
export function IntroVideo({ onClose, firstRun = false }: { onClose: () => void; firstRun?: boolean }) {
  const [i, setI] = useState(0)
  const [t, setT] = useState(0)
  const [playing, setPlaying] = useState(true)
  const reduced = useReducedMotion()
  const stage = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  const closeBtn = useRef<HTMLButtonElement>(null)
  const [muted, setMuted] = useState(readMuted)
  const toggleMute = useCallback(() => {
    setMuted((m) => {
      try {
        localStorage.setItem(MUTE_KEY, m ? '0' : '1')
      } catch {
        /* inställningen sparas bara om det går */
      }
      return !m
    })
  }, [])

  useLayoutEffect(() => {
    const el = stage.current
    if (!el) return
    const fit = () => setScale(Math.min(el.clientWidth / W, el.clientHeight / H))
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Tiden går framåt medan filmen spelas. Vid slutet stannar den på sista bilden.
  useEffect(() => {
    if (!playing) return
    let last = performance.now()
    let raf = 0
    const tick = () => {
      const now = performance.now()
      const dt = Math.min(100, Math.max(0, now - last))
      last = now
      setT((x) => x + dt)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing])

  useEffect(() => {
    if (t < SCENES[i].dur) return
    if (i < SCENES.length - 1) {
      setI(i + 1)
      setT(0)
    } else {
      setT(SCENES[i].dur)
      setPlaying(false)
    }
  }, [t, i])

  const go = useCallback((n: number) => {
    setI(Math.max(0, Math.min(SCENES.length - 1, n)))
    setT(0)
    setPlaying(true)
  }, [])

  const ended = i === SCENES.length - 1 && t >= SCENES[i].dur
  const toggle = useCallback(() => {
    if (ended) return go(0)
    setPlaying((p) => !p)
  }, [ended, go])

  useEffect(() => {
    closeBtn.current?.focus()
  }, [])

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      } else if (e.key === ' ') {
        // Mellanslag pausar alltid, även när en knapp har fokus (Retur trycker på knappen).
        e.preventDefault()
        toggle()
      } else if (e.key === 'm' || e.key === 'M') toggleMute()
      else if (e.key === 'ArrowRight') go(i + 1)
      else if (e.key === 'ArrowLeft') go(t > 1500 ? i : i - 1)
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose, toggle, toggleMute, go, i, t])

  const elapsed = SCENES.slice(0, i).reduce((a, s) => a + s.dur, 0) + Math.min(t, SCENES[i].dur)
  useIntroAudio(elapsed, playing && !ended, muted)
  // Med minskad rörelse visas varje scen färdig direkt.
  const st = reduced ? SCENES[i].dur : t
  const sceneOpacity = reduced ? 1 : Math.min(at(t, 0, FADE), i === SCENES.length - 1 ? 1 : 1 - clamp((t - (SCENES[i].dur - FADE)) / FADE))

  return (
    <div role="dialog" aria-modal="true" aria-label="Introduktion till Saldo" className="fixed inset-0 z-[100] flex flex-col bg-bg">
      <div className="drag flex h-[52px] flex-none items-center gap-3 px-5">
        <span className="w-[64px]" />
        <span className="text-[13px] font-semibold text-text2">Introduktion</span>
        <span className="text-[13px] text-text3" aria-live="polite">
          {i + 1} av {SCENES.length} · {SCENES[i].title}
        </span>
        <span className="flex-1" />
        <button ref={closeBtn} type="button" onClick={onClose} className="btn">
          {firstRun ? 'Hoppa över' : 'Stäng'} <kbd>esc</kbd>
        </button>
      </div>

      <div ref={stage} className="relative min-h-0 flex-1 overflow-hidden" onClick={(e) => e.target === e.currentTarget && toggle()}>
        <div
          className="absolute left-1/2 top-1/2 overflow-hidden rounded-[28px] border border-line"
          style={{ width: W, height: H, transform: `translate(-50%, -50%) scale(${scale * 0.96})`, background: 'radial-gradient(120% 90% at 85% 10%, var(--accentSoft), var(--surface2) 60%)' }}
          onClick={toggle}
        >
          <div className="h-full w-full" style={{ opacity: sceneOpacity }} onClick={(e) => e.target instanceof HTMLButtonElement && e.stopPropagation()}>
            {SCENES[i].render(st, onClose)}
          </div>
          {!playing && !ended && (
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <span className="flex h-24 w-24 items-center justify-center rounded-full bg-[rgba(0,0,0,.45)] text-white">
                <svg width="38" height="38" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z" /></svg>
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-none items-center gap-4 px-6 pb-5 pt-3">
        <button type="button" onClick={toggle} aria-label={ended ? 'Spela igen' : playing ? 'Pausa' : 'Spela'} className="flex h-9 w-9 flex-none cursor-pointer items-center justify-center rounded-full border-0 bg-accent text-accent-text">
          {ended ? (
            <Icon name="refresh" size={16} stroke={2.2} />
          ) : playing ? (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M6 4h4v16H6zM14 4h4v16h-4z" /></svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z" /></svg>
          )}
        </button>
        <div role="group" aria-label="Kapitel" className="flex flex-1 gap-1.5">
          {SCENES.map((s, j) => (
            <button
              key={s.title}
              type="button"
              onClick={() => go(j)}
              title={s.title}
              aria-label={`Kapitel ${j + 1}: ${s.title}`}
              aria-current={j === i ? 'step' : undefined}
              className="group flex h-6 cursor-pointer items-center border-0 bg-transparent p-0"
              style={{ flex: s.dur }}
            >
              <span className="h-1.5 w-full overflow-hidden rounded-full bg-line transition-[height] group-hover:h-2.5">
                <span className="block h-full bg-accent" style={{ width: `${j < i ? 100 : j > i ? 0 : (Math.min(t, s.dur) / s.dur) * 100}%` }} />
              </span>
            </button>
          ))}
        </div>
        <button type="button" onClick={toggleMute} aria-label={muted ? 'Slå på ljudet' : 'Stäng av ljudet'} aria-pressed={muted} title={`${muted ? 'Slå på' : 'Stäng av'} ljudet (M)`} className="flex h-8 w-8 flex-none cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-text2 hover:bg-surface2 hover:text-text">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="none" />
            {muted ? <path d="M16 9.5l5 5M21 9.5l-5 5" /> : <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />}
          </svg>
        </button>
        <span className="num w-[86px] text-right text-[12.5px] tabular-nums text-text3">
          {mmss(elapsed)} / {mmss(TOTAL)}
        </span>
      </div>
    </div>
  )
}
