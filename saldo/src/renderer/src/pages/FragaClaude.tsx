import type { BetaContentBlockParam, BetaMessageParam } from '@anthropic-ai/sdk/resources/beta/messages/messages'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { usePrivateLock } from '@/components/layout/PrivateLock'
import { Topbar } from '@/components/layout/Topbar'
import { Icon } from '@/components/ui/icon'
import { Markdown } from '@/components/ui/markdown'
import { Banner, Button, EmptyState, Segmented, Switch } from '@/components/ui/primitives'
import { toastError, toastOk } from '@/components/ui/toast'
import { assistantSettings, claudeApi, DEFAULT_ASSISTANT, MODEL_LABEL } from '@/lib/assistant'
import { TOOL_LABELS } from '@/lib/assistant-tools'
import { formatNumber } from '@/lib/format'
import type { AssistantSettings } from '@/lib/types'
import { useStore } from '@/store'
import { useChat } from '@/store/chat'
import type { ClaudeKeyStatus, ClaudeModel } from '../../../shared/claude'

/* ---------- Inställningar (används både här och under Inställningar) ---------- */

function SRow({ children }: { children: ReactNode }) {
  return <div className="flex items-center gap-4 border-b border-line px-4 py-3 last:border-b-0">{children}</div>
}
function SLabel({ title, sub, id }: { title: ReactNode; sub?: ReactNode; id?: string }) {
  return (
    <div className="flex-1">
      <div id={id}>{title}</div>
      {sub && <div className="text-label text-text3">{sub}</div>}
    </div>
  )
}

export function useClaudeKey() {
  const [status, setStatus] = useState<ClaudeKeyStatus | null>(null)
  const profileId = useStore((s) => s.profile?.id)
  useEffect(() => {
    let live = true
    const api = claudeApi()
    if (!api) return setStatus({ configured: false })
    api.keyStatus().then((s) => live && setStatus(s), () => live && setStatus({ configured: false }))
    return () => {
      live = false
    }
  }, [profileId])
  return [status, setStatus] as const
}

export function ClaudeSettings({ status, setStatus }: { status: ClaudeKeyStatus | null; setStatus: (s: ClaudeKeyStatus) => void }) {
  const update = useStore((s) => s.update)
  const saved = useStore((s) => s.data?.settings.assistant)
  const o = { ...DEFAULT_ASSISTANT, ...saved }
  const set = (p: Partial<AssistantSettings>) => update((x) => void (x.settings.assistant = { ...assistantSettings(x), ...p }))
  const [key, setKey] = useState('')
  const [saving, setSaving] = useState(false)
  const api = claudeApi()

  const save = async () => {
    if (!api) return
    setSaving(true)
    const r = await api.setKey(key)
    setSaving(false)
    if (!r.ok) return toastError(r.error)
    setKey('')
    setStatus(r.status)
    toastOk('API-nyckeln fungerar och är sparad krypterad')
  }

  return (
    <div className="card">
      <SRow>
        <SLabel id="sw-claude" title="Fråga Claude" sub="Chatt om din ekonomi. Uppgifter som Claude hämtar för att svara skickas till Anthropic. Av som standard." />
        <Switch checked={o.enabled} onChange={(v) => set({ enabled: v })} labelledBy="sw-claude" />
      </SRow>
      <SRow>
        <SLabel
          title="API-nyckel från Anthropic"
          sub={
            status?.configured ? (
              <>Inlagd (slutar på …{status.hint}), sparad krypterad med nyckelringen på den här datorn.</>
            ) : (
              <>
                Skapas på <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">console.anthropic.com</a>. Du betalar per fråga till Anthropic; ett claude.ai-abonnemang räcker inte.
              </>
            )
          }
        />
        {status?.configured ? (
          <Button
            onClick={async () => {
              if (!api) return
              setStatus(await api.removeKey())
              toastOk('API-nyckeln är borttagen')
            }}
          >
            Ta bort nyckeln
          </Button>
        ) : (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              void save()
            }}
          >
            <input className="f w-[240px]" type="password" autoComplete="off" spellCheck={false} placeholder="sk-ant-…" aria-label="API-nyckel" value={key} onChange={(e) => setKey(e.target.value)} disabled={!api} />
            <Button type="submit" variant="primary" disabled={!key.trim() || saving || !api}>
              {saving ? <span className="spinner" style={{ width: 12, height: 12 }} /> : null} Spara
            </Button>
          </form>
        )}
      </SRow>
      <SRow>
        <SLabel title="Modell" sub="Opus är den mest kapabla. Sonnet kostar ungefär hälften och räcker för de flesta frågor." />
        <Segmented<ClaudeModel> label="Modell" value={o.model} onChange={(v) => set({ model: v })} options={[{ value: 'claude-opus-5-5', label: 'Opus 5.5' }, { value: 'claude-sonnet-5-5', label: 'Sonnet 5.5' }]} />
      </SRow>
      <SRow>
        <SLabel id="sw-claude-web" title="Sök på webben" sub="För aktuella regler, skatter och räntor (t.ex. Skatteverket). Claude ombeds att inte ta med dina belopp i sökningarna." />
        <Switch checked={o.webSearch} onChange={(v) => set({ webSearch: v })} labelledBy="sw-claude-web" />
      </SRow>
      <SRow>
        <SLabel id="sw-claude-anon" title="Dölj era namn" sub="I den gemensamma ekonomin kallas ni Du och Sambon i det som skickas. Namn i transaktionstexter (t.ex. Swish) skickas ändå." />
        <Switch checked={o.anonymize} onChange={(v) => set({ anonymize: v })} labelledBy="sw-claude-anon" />
      </SRow>
    </div>
  )
}

/* ---------- Chatten ---------- */

type Part = { kind: 'text'; text: string } | { kind: 'tool'; name: string }
type Turn = { role: 'user'; text: string } | { role: 'assistant'; parts: Part[]; sources: { url: string; title: string }[] }

/** Konversationen som den ska visas: frågor, och svar med verktyg och källor (ett svar kan bestå av flera anrop). */
export function toTurns(messages: BetaMessageParam[]): Turn[] {
  const out: Turn[] = []
  for (const m of messages) {
    if (m.role === 'user') {
      const text = typeof m.content === 'string' ? m.content : m.content.map((b) => (b.type === 'text' ? b.text : '')).join('')
      if (text) out.push({ role: 'user', text })
      continue
    }
    if (m.role !== 'assistant') continue
    let t = out[out.length - 1]
    if (!t || t.role !== 'assistant') out.push((t = { role: 'assistant', parts: [], sources: [] }))
    const blocks: BetaContentBlockParam[] = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content
    for (const b of blocks) {
      const last = t.parts[t.parts.length - 1]
      if (b.type === 'text') {
        // Svar med källor delas upp i flera textblock; de sätts ihop igen.
        if (last?.kind === 'text') last.text += b.text
        else t.parts.push({ kind: 'text', text: b.text })
        for (const c of b.citations ?? []) if (c.type === 'web_search_result_location' && !t.sources.some((s) => s.url === c.url)) t.sources.push({ url: c.url, title: c.title ?? c.url })
      } else if (b.type === 'tool_use' || b.type === 'server_tool_use') t.parts.push({ kind: 'tool', name: b.name })
    }
  }
  return out
}

function ToolChips({ names, live = false }: { names: string[]; live?: boolean }) {
  if (!names.length) return null
  return (
    <div className="mb-2 flex flex-wrap gap-1.5">
      {names.map((n, i) => (
        <span key={i} className="chip text-text2">
          {live && i === names.length - 1 ? <span className="spinner" style={{ width: 10, height: 10 }} /> : <Icon name={n === 'web_search' ? 'search' : 'check'} size={12} />}
          {TOOL_LABELS[n] ?? n}
        </span>
      ))}
    </div>
  )
}

function Answer({ parts, sources, live }: { parts: Part[]; sources: { url: string; title: string }[]; live?: ReactNode }) {
  // Verktygen som hör till en text visas ovanför den.
  const groups: { tools: string[]; text: string }[] = []
  for (const p of parts) {
    const g = groups[groups.length - 1]
    if (p.kind === 'tool') {
      if (g && !g.text) g.tools.push(p.name)
      else groups.push({ tools: [p.name], text: '' })
    } else if (g && !g.text) g.text = p.text
    else groups.push({ tools: [], text: p.text })
  }
  return (
    <article aria-label="Svar från Claude" className="flex gap-3">
      <span aria-hidden="true" className="mt-0.5 flex h-7 w-7 flex-none items-center justify-center rounded-full bg-accent-soft text-accent">
        <Icon name="sparkle" size={15} />
      </span>
      <div className="min-w-0 flex-1 pt-0.5">
        {groups.map((g, i) => (
          <div key={i}>
            <ToolChips names={g.tools} />
            {g.text && <Markdown text={g.text} />}
          </div>
        ))}
        {live}
        {sources.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-label text-text3">
            Källor:
            {sources.map((s) => (
              <a key={s.url} className="chip max-w-[260px] truncate" href={s.url} target="_blank" rel="noreferrer" title={s.url}>
                {s.title}
              </a>
            ))}
          </div>
        )}
      </div>
    </article>
  )
}

function Suggestions({ onPick, locked, household }: { onPick: (q: string) => void; locked: boolean; household: boolean }) {
  const list = [
    ...(locked
      ? []
      : ['Hur ser min ekonomi ut just nu, och vad sticker ut?', 'Var kan jag dra ner på mina utgifter utan att det märks så mycket?', 'Vilka abonnemang och fasta kostnader har jag?', 'Räcker pengarna när jag slutar jobba, enligt mina pensionsscenarier?']),
    ...(household ? ['Hur fördelas våra gemensamma kostnader, och vad har ökat mest?'] : []),
    'Hur mycket har jag om 15 år om jag sparar 3 000 kr i månaden på ISK?'
  ]
  return (
    <div className="mx-auto flex max-w-[640px] flex-col items-center gap-4 pt-[8vh] text-center">
      <span aria-hidden="true" className="flex h-12 w-12 items-center justify-center rounded-[14px] bg-accent-soft text-accent">
        <Icon name="sparkle" size={24} />
      </span>
      <div>
        <h2 className="m-0 text-title2 font-semibold">Fråga Claude om din ekonomi</h2>
        <p className="mb-0 mt-1.5 text-text2">Claude hämtar de siffror som behövs ur Saldo och resonerar kring budget, sparande, pension och er gemensamma ekonomi.</p>
      </div>
      <div className="grid w-full grid-cols-2 gap-2">
        {list.map((q) => (
          <button key={q} type="button" onClick={() => onPick(q)} className="card cursor-pointer px-3.5 py-2.5 text-left text-[13px] text-text hover:bg-surface2">
            {q}
          </button>
        ))}
      </div>
    </div>
  )
}

export function FragaClaude() {
  const data = useStore((s) => s.data)
  const locked = useStore((s) => s.privateLocked)
  const o = assistantSettings(data)
  const api = claudeApi()
  const [status, setStatus] = useClaudeKey()
  const { messages, busy, draft, thinking, activity, error, cost, ask, stop, reset } = useChat()
  const [text, setText] = useState('')
  const scroller = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const priv = usePrivateLock()
  const turns = useMemo(() => toTurns(messages), [messages])

  useEffect(() => {
    const el = scroller.current
    if (el) el.scrollTop = el.scrollHeight
  }, [turns, draft, activity.length, busy, error])

  if (!api)
    return (
      <>
        <Topbar title="Fråga Claude" />
        <main className="flex-1 overflow-auto px-7 pb-7 pt-5">
          <EmptyState icon="sparkle" title="Finns i Mac-appen">
            Chatten med Claude använder en API-nyckel som lagras krypterad i Mac-appen. Den går inte att använda i webbversionen.
          </EmptyState>
        </main>
      </>
    )

  if (!status)
    return (
      <>
        <Topbar title="Fråga Claude" />
        <main className="flex-1" />
      </>
    )

  if (!o.enabled || !status.configured)
    return (
      <>
        <Topbar title="Fråga Claude" />
        <main className="flex-1 overflow-auto px-7 pb-7 pt-5">
          <div className="mx-auto flex max-w-[720px] flex-col gap-4">
            <section aria-label="Om Fråga Claude" className="card px-5 py-4">
              <div className="mb-2 flex items-center gap-2.5">
                <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-soft text-accent">
                  <Icon name="sparkle" size={17} />
                </span>
                <h2 className="m-0 text-title2 font-semibold">Fråga Claude om din ekonomi</h2>
              </div>
              <ul className="m-0 flex flex-col gap-1.5 pl-5 text-text2">
                <li>Claude är en AI från Anthropic. Den hämtar sammanställningar ur Saldo (t.ex. utgifter per kategori eller en sökning bland transaktionerna) när den behöver dem för att svara.</li>
                <li>Det som hämtas skickas till Anthropic. Allt annat stannar på datorn. Konversationen sparas inte i Saldo.</li>
                <li>När de privata delarna är låsta får Claude bara se den gemensamma ekonomin.</li>
                <li>Kostar ungefär 0,30–0,70 kr per fråga beroende på modell och fråga, som du betalar direkt till Anthropic.</li>
                <li>Svaren är inte finansiell rådgivning och kan innehålla fel. Kontrollera viktiga beslut.</li>
              </ul>
            </section>
            <ClaudeSettings status={status} setStatus={setStatus} />
          </div>
        </main>
      </>
    )

  const send = (q: string) => {
    if (!q.trim() || busy) return
    setText('')
    void ask(q)
    input.current?.focus()
  }

  const last = turns[turns.length - 1]
  const liveBody = busy ? (
    <div>
      <ToolChips names={activity} live={!draft} />
      {draft ? (
        <Markdown text={draft} />
      ) : (
        <div className="flex items-center gap-2 text-label text-text3" aria-live="polite">
          {!activity.length && <span className="spinner" style={{ width: 12, height: 12 }} />}
          <span className="line-clamp-2 italic">{thinking ? thinking.slice(-220) : 'Tänker…'}</span>
        </div>
      )}
    </div>
  ) : null

  return (
    <>
      <Topbar title="Fråga Claude" />
      <main className="flex min-h-0 flex-1 flex-col">
        <div ref={scroller} className="flex-1 overflow-auto px-7 pb-4 pt-5" aria-live="off">
          <div className="mx-auto flex max-w-[760px] flex-col gap-5">
            {locked && (
              <Banner level="info" title="De privata delarna är låsta" action={<Button onClick={() => priv.unlock()}><Icon name="fingerprint" size={14} /> Lås upp</Button>}>
                Claude ser bara den gemensamma ekonomin just nu.
              </Banner>
            )}
            {!turns.length && !busy && <Suggestions onPick={send} locked={locked} household={!!data?.household} />}
            {turns.map((t, i) =>
              t.role === 'user' ? (
                <div key={i} className="flex justify-end">
                  <div aria-label="Din fråga" className="max-w-[80%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-accent px-3.5 py-2 text-[13.5px] text-accent-text">
                    {t.text}
                  </div>
                </div>
              ) : (
                <Answer key={i} parts={t.parts} sources={t.sources} live={i === turns.length - 1 ? liveBody : undefined} />
              )
            )}
            {busy && last?.role !== 'assistant' && <Answer parts={[]} sources={[]} live={liveBody} />}
            {error && (
              <Banner level="neg" title="Claude kunde inte svara">
                {error}
              </Banner>
            )}
          </div>
        </div>
        <div className="flex-none border-t border-line bg-surface px-7 py-3">
          <form
            className="mx-auto flex max-w-[760px] items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              send(text)
            }}
          >
            <textarea
              ref={input}
              className="f min-h-[38px] flex-1 resize-none py-2 leading-[20px]"
              style={{ height: 'auto', maxHeight: 160 }}
              rows={Math.min(6, Math.max(1, text.split('\n').length))}
              placeholder={locked ? 'Fråga om den gemensamma ekonomin…' : 'Fråga om din ekonomi…'}
              aria-label="Fråga till Claude"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  send(text)
                }
              }}
            />
            {busy ? (
              <Button type="button" className="h-[38px]" onClick={stop} aria-label="Stoppa svaret">
                <Icon name="stop" size={13} /> Stoppa
              </Button>
            ) : (
              <Button type="submit" variant="primary" className="h-[38px]" disabled={!text.trim()} aria-label="Skicka">
                <Icon name="send" size={14} /> Skicka
              </Button>
            )}
          </form>
          <div className="mx-auto mt-1.5 flex max-w-[760px] items-center gap-3 text-small text-text3">
            <span>{MODEL_LABEL[o.model]}{o.webSearch ? ' · webbsökning på' : ''}</span>
            {cost > 0 && <span className="num">Den här konversationen: ca {formatNumber(cost, cost < 10 ? 2 : 0)} kr</span>}
            <span className="flex-1" />
            <span>Kan innehålla fel · inte finansiell rådgivning</span>
            {turns.length > 0 && (
              <button type="button" className="cursor-pointer border-0 bg-transparent p-0 text-small text-accent" onClick={reset}>
                Ny konversation
              </button>
            )}
          </div>
        </div>
      </main>
    </>
  )
}
