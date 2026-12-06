import type { BetaContentBlock, BetaMessageParam, BetaToolResultBlockParam, BetaToolUseBlock } from '@anthropic-ai/sdk/resources/beta/messages/messages'
import { create } from 'zustand'
import { assistantSettings, claudeApi, costKr, systemPrompt } from '@/lib/assistant'
import { availableTools, runTool } from '@/lib/assistant-tools'
import { isoDate } from '@/lib/format'
import { uid } from '@/lib/utils'
import { useStore } from '@/store'

/**
 * Konversationen med Claude. Finns bara i minnet: den sparas inte och försvinner när du byter användare,
 * låser de privata delarna (om den innehöll privata uppgifter) eller startar en ny.
 */

/** Varv i följd utan att Claude blir klar innan vi avbryter (skydd mot loopar). */
const MAX_STEPS = 16

interface ChatState {
  messages: BetaMessageParam[]
  /** Konversationen innehåller privat data (startad när de privata delarna var olåsta). */
  hasPrivate: boolean
  busy: boolean
  /** Text som strömmar in just nu. */
  draft: string
  thinking: string
  /** Vad Claude gör just nu (verktyg). */
  activity: string[]
  error: string | null
  /** Ungefärlig kostnad för konversationen, kr. */
  cost: number
  turnId: string | null
  ask: (text: string) => Promise<void>
  stop: () => void
  reset: () => void
}

const empty = { messages: [], hasPrivate: false, busy: false, draft: '', thinking: '', activity: [], error: null, cost: 0, turnId: null }

export const useChat = create<ChatState>((set, get) => ({
  ...empty,

  reset: () => {
    get().stop()
    set({ ...empty })
  },

  stop: () => {
    const id = get().turnId
    if (id) void claudeApi()?.abort(id)
  },

  ask: async (text) => {
    const api = claudeApi()
    const q = text.trim()
    if (!api || !q || get().busy) return
    const app = useStore.getState()
    if (!app.data) return
    set((s) => ({ messages: [...s.messages, { role: 'user', content: q }], busy: true, error: null, draft: '', thinking: '', activity: [], hasPrivate: s.hasPrivate || !app.privateLocked }))

    const off = api.onEvent((ev) => {
      if (ev.id !== get().turnId) return
      if (ev.kind === 'text') set((s) => ({ draft: s.draft + ev.text }))
      else if (ev.kind === 'thinking') set((s) => ({ thinking: s.thinking + ev.text }))
      else set((s) => ({ activity: [...s.activity, ev.name], draft: '' }))
    })
    try {
      for (let step = 0; step < MAX_STEPS; step++) {
        // Läs om läget varje varv: låser du mitt i ett svar får Claude bara de gemensamma verktygen.
        const { data, privateLocked } = useStore.getState()
        if (!data) return
        const opts = assistantSettings(data)
        const tools = availableTools(data, privateLocked)
        const id = uid('turn')
        set({ turnId: id, draft: '', thinking: '', activity: [] })
        const res = await api.turn({
          id,
          model: opts.model,
          effort: 'medium',
          system: systemPrompt({ today: isoDate(new Date()), locked: privateLocked, household: !!data.household, anonymize: opts.anonymize, webSearch: opts.webSearch }),
          tools: tools.map(({ name, description, input_schema }) => ({ name, description, input_schema })),
          webSearch: opts.webSearch,
          messages: get().messages
        })
        if (!res.ok) {
          if (res.code !== 'aborted') set({ error: res.error })
          return
        }
        const m = res.message
        set((s) => ({ cost: s.cost + costKr(m.model, m.usage) }))
        if (m.stop_reason === 'refusal') {
          // Ett avböjt svar kan sluta mitt i; det läggs inte till så att konversationen går att fortsätta.
          set({ error: 'Claude kunde inte svara på den frågan. Formulera om den och försök igen.' })
          return
        }
        // Hela svaret (även tankeblock) skickas tillbaka oförändrat i nästa anrop.
        set((s) => ({ messages: [...s.messages, { role: 'assistant', content: m.content }], draft: '', thinking: '' }))
        if (m.stop_reason === 'pause_turn') continue
        const uses = m.content.filter((b: BetaContentBlock): b is BetaToolUseBlock => b.type === 'tool_use')
        if (!uses.length) return
        if (m.stop_reason === 'max_tokens') {
          set({ error: 'Svaret blev för långt och avbröts. Försök med en mer avgränsad fråga.' })
          return
        }
        const ctx = { d: data, anonymize: opts.anonymize, today: new Date() }
        const results: BetaToolResultBlockParam[] = uses.map((u) => {
          const r = runTool(ctx, useStore.getState().privateLocked, u.name, u.input)
          return { type: 'tool_result', tool_use_id: u.id, content: r.content, ...(r.ok ? {} : { is_error: true }) }
        })
        set((s) => ({ messages: [...s.messages, { role: 'user', content: results }] }))
      }
      set({ error: 'Claude behövde för många steg för att svara. Försök med en mer avgränsad fråga.' })
    } finally {
      off()
      set({ busy: false, turnId: null, draft: '', thinking: '', activity: [] })
    }
  }
}))

// Byter du användare försvinner konversationen. Låser du de privata delarna försvinner den om den innehöll privata uppgifter.
useStore.subscribe((s, p) => {
  if (s.profile?.id !== p.profile?.id) useChat.getState().reset()
  else if (s.privateLocked && !p.privateLocked && useChat.getState().hasPrivate) useChat.getState().reset()
})
