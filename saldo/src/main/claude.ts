import Anthropic from '@anthropic-ai/sdk'
import type { BetaToolUnion } from '@anthropic-ai/sdk/resources/beta/messages/messages'
import { type BrowserWindow } from 'electron'
import type { ClaudeErrorCode, ClaudeEvent, ClaudeKeyStatus, ClaudeTurnRequest, ClaudeTurnResult } from '../shared/claude'
import { reauth } from './auth'
import { activeProfile, profileClaudeKey, readSecret, writeSecret } from './profiles'
import { secLog } from './seclog'
import { handle } from './security'
import { v } from './validate'
import { removeWithBackups } from './vault'

/**
 * Claude-chatten. API-nyckeln lagras krypterad per användare och används bara här i main-processen.
 * Gränssnittet skickar konversationen och verktygsbeskrivningarna; verktygen körs i gränssnittet mot den
 * lokala datan, och bara resultaten skickas vidare till Claude.
 */

const MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5'])
const EFFORTS = new Set(['low', 'medium', 'high'])

const TURN_ID = /^[A-Za-z0-9_-]{1,64}$/

/** Schemat för ett varv i chatten. Meddelandena följer API:ts format och begränsas i storlek. */
export const turnRequest = v.object({
  id: v.string({ max: 64, pattern: TURN_ID }),
  model: v.literal('claude-opus-5-5', 'claude-sonnet-5-5'),
  effort: v.literal('low', 'medium', 'high'),
  system: v.string({ max: 20_000 }),
  tools: v.array(
    v.object({
      name: v.string({ min: 1, max: 64, pattern: /^[a-z0-9_]+$/ }),
      description: v.string({ max: 4000 }),
      input_schema: v.json({ maxBytes: 20_000, maxDepth: 12 })
    }),
    { max: 32 }
  ),
  webSearch: v.bool(),
  messages: v.json({ maxBytes: 8_000_000, maxDepth: 30 })
})

export function registerClaude(win: () => BrowserWindow | null, guards: { use: (() => void)[]; manage: (() => void)[] }) {
  const running = new Map<string, AbortController>()

  const readKey = (): string | null => {
    const who = activeProfile()
    if (!who) return null
    try {
      return readSecret(profileClaudeKey(who), 'claude-key', who, 4096)
    } catch {
      secLog('key.read-failed', { kind: 'claude' })
      return null
    }
  }

  handle('claude:key-status', [], (): ClaudeKeyStatus => {
    const k = readKey()
    return k ? { configured: true, hint: k.slice(-4) } : { configured: false }
  }, guards.manage)

  /** Kontrollerar nyckeln mot API:t (kostar inga tokens) och sparar den krypterad. */
  handle('claude:key-set', [v.string({ max: 400 })], async (_e, key: string): Promise<{ ok: true; status: ClaudeKeyStatus } | { ok: false; error: string }> => {
    const who = activeProfile()!
    await reauth(who, 'spara API-nyckeln')
    const k = String(key ?? '').trim()
    if (!/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(k)) return { ok: false, error: 'Det ser inte ut som en API-nyckel från Anthropic (den börjar med sk-ant-).' }
    try {
      await new Anthropic({ apiKey: k, maxRetries: 1, timeout: 20_000, dangerouslyAllowBrowser: false }).models.retrieve('claude-opus-5-5')
    } catch (e) {
      const { code, error } = describe(e)
      if (code === 'auth') return { ok: false, error: 'Anthropic godkände inte nyckeln. Kontrollera att den är rätt kopierad och inte återkallad.' }
      return { ok: false, error }
    }
    writeSecret(profileClaudeKey(who), 'claude-key', who, k)
    secLog('key.imported', { kind: 'claude' })
    return { ok: true, status: { configured: true, hint: k.slice(-4) } }
  }, guards.manage)

  handle('claude:key-remove', [], async () => {
    const who = activeProfile()!
    await reauth(who, 'ta bort API-nyckeln')
    removeWithBackups(profileClaudeKey(who))
    secLog('key.removed', { kind: 'claude' })
    return { configured: false }
  }, guards.manage)

  handle('claude:abort', [v.string({ max: 64, pattern: TURN_ID })], (_e, id: string) => {
    running.get(id)?.abort()
  })

  /** Ett anrop till Claude (ett varv i chatten). Text strömmas som händelser, hela svaret returneras. */
  handle('claude:turn', [turnRequest], async (_e, req: ClaudeTurnRequest): Promise<ClaudeTurnResult> => {
    const key = readKey()
    if (!key) return { ok: false, code: 'nokey', error: 'Ingen API-nyckel är inlagd.' }
    if (!MODELS.has(req.model) || !EFFORTS.has(req.effort)) return { ok: false, code: 'bad', error: 'Okänd modell eller nivå.' }
    const send = (ev: ClaudeEvent) => {
      const w = win()
      if (w && !w.isDestroyed()) w.webContents.send('claude:event', ev)
    }
    if (running.size >= 3) return { ok: false, code: 'rate', error: 'Vänta tills de pågående svaren är klara.' }
    const ctl = new AbortController()
    running.set(req.id, ctl)
    try {
      const client = new Anthropic({ apiKey: key, maxRetries: 2, timeout: 600_000 })
      const tools: BetaToolUnion[] = req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.input_schema, eager_input_streaming: true }))
      if (req.webSearch) tools.push({ type: 'web_search_20260318', name: 'web_search', max_uses: 5, user_location: { type: 'approximate', country: 'SE', timezone: 'Europe/Stockholm' } })
      const stream = client.beta.messages.stream(
        {
          model: req.model,
          max_tokens: 32000,
          betas: ['server-side-fallback-2026-07-01'],
          // Om modellen avböjer av säkerhetsskäl tar en annan modell över i samma anrop.
          fallbacks: 'default',
          thinking: { type: 'adaptive', display: 'summarized' },
          output_config: { effort: req.effort },
          // Systemprompt och verktyg är oförändrade mellan varven och cachas.
          cache_control: { type: 'ephemeral' },
          system: req.system,
          tools,
          messages: req.messages
        },
        { signal: ctl.signal }
      )
      stream.on('text', (text) => send({ id: req.id, kind: 'text', text }))
      stream.on('thinking', (text) => send({ id: req.id, kind: 'thinking', text }))
      stream.on('streamEvent', (ev) => {
        if (ev.type === 'content_block_start' && (ev.content_block.type === 'tool_use' || ev.content_block.type === 'server_tool_use')) send({ id: req.id, kind: 'tool', name: ev.content_block.name })
      })
      const message = await stream.finalMessage()
      return { ok: true, message }
    } catch (e) {
      return { ok: false, ...describe(e) }
    } finally {
      running.delete(req.id)
    }
  }, guards.use)
}

function describe(e: unknown): { code: ClaudeErrorCode; error: string } {
  if (e instanceof Anthropic.APIUserAbortError) return { code: 'aborted', error: 'Avbrutet.' }
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return { code: 'auth', error: 'API-nyckeln godkändes inte. Lägg in en ny under Inställningar.' }
  if (e instanceof Anthropic.RateLimitError) return { code: 'rate', error: 'För många frågor på kort tid, eller så är kontots gräns nådd. Vänta en stund eller kontrollera kontot hos Anthropic.' }
  if (e instanceof Anthropic.BadRequestError) return { code: 'bad', error: `Claude kunde inte svara: ${e.message}` }
  if (e instanceof Anthropic.InternalServerError) return { code: 'overloaded', error: 'Claude är överbelastad just nu. Försök igen om en stund.' }
  if (e instanceof Anthropic.APIConnectionError) return { code: 'network', error: 'Kunde inte nå Claude. Kontrollera internetanslutningen.' }
  if (e instanceof Anthropic.APIError) return { code: 'other', error: `Claude svarade med fel ${e.status ?? ''}: ${e.message}` }
  // Ett avbrutet eller trasigt flöde mitt i svaret.
  return { code: 'network', error: e instanceof Error ? e.message : String(e) }
}
