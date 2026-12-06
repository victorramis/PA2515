import Anthropic from '@anthropic-ai/sdk'
import type { BetaToolUnion } from '@anthropic-ai/sdk/resources/beta/messages/messages'
import { type BrowserWindow, ipcMain } from 'electron'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { ClaudeErrorCode, ClaudeEvent, ClaudeKeyStatus, ClaudeTurnRequest, ClaudeTurnResult } from '../shared/claude'
import { activeProfile, profileClaudeKey } from './profiles'

/**
 * Claude-chatten. API-nyckeln lagras krypterad per användare och används bara här i main-processen.
 * Gränssnittet skickar konversationen och verktygsbeskrivningarna; verktygen körs i gränssnittet mot den
 * lokala datan, och bara resultaten skickas vidare till Claude.
 */

const MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5'])
const EFFORTS = new Set(['low', 'medium', 'high'])

export function registerClaude(win: () => BrowserWindow | null, decrypt: (b: Buffer) => string, encrypt: (s: string) => Buffer) {
  const running = new Map<string, AbortController>()

  const readKey = (): string | null => {
    const who = activeProfile()
    if (!who || !existsSync(profileClaudeKey(who))) return null
    try {
      return decrypt(readFileSync(profileClaudeKey(who)))
    } catch {
      return null
    }
  }

  ipcMain.handle('claude:key-status', (): ClaudeKeyStatus => {
    const k = readKey()
    return k ? { configured: true, hint: k.slice(-4) } : { configured: false }
  })

  /** Kontrollerar nyckeln mot API:t (kostar inga tokens) och sparar den krypterad. */
  ipcMain.handle('claude:key-set', async (_e, key: string): Promise<{ ok: true; status: ClaudeKeyStatus } | { ok: false; error: string }> => {
    const who = activeProfile()
    if (!who) return { ok: false, error: 'Ingen användare är vald.' }
    const k = String(key ?? '').trim()
    if (!/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(k)) return { ok: false, error: 'Det ser inte ut som en API-nyckel från Anthropic (den börjar med sk-ant-).' }
    try {
      await new Anthropic({ apiKey: k, maxRetries: 1, timeout: 20_000 }).models.retrieve('claude-opus-5-5')
    } catch (e) {
      const { code, error } = describe(e)
      if (code === 'auth') return { ok: false, error: 'Anthropic godkände inte nyckeln. Kontrollera att den är rätt kopierad och inte återkallad.' }
      return { ok: false, error }
    }
    mkdirSync(dirname(profileClaudeKey(who)), { recursive: true })
    writeFileSync(profileClaudeKey(who), encrypt(k))
    return { ok: true, status: { configured: true, hint: k.slice(-4) } }
  })

  ipcMain.handle('claude:key-remove', () => {
    const who = activeProfile()
    if (who && existsSync(profileClaudeKey(who))) rmSync(profileClaudeKey(who))
    return { configured: false }
  })

  ipcMain.handle('claude:abort', (_e, id: string) => {
    running.get(id)?.abort()
  })

  /** Ett anrop till Claude (ett varv i chatten). Text strömmas som händelser, hela svaret returneras. */
  ipcMain.handle('claude:turn', async (_e, req: ClaudeTurnRequest): Promise<ClaudeTurnResult> => {
    const key = readKey()
    if (!key) return { ok: false, code: 'nokey', error: 'Ingen API-nyckel är inlagd.' }
    if (!MODELS.has(req.model) || !EFFORTS.has(req.effort)) return { ok: false, code: 'bad', error: 'Okänd modell eller nivå.' }
    const send = (ev: ClaudeEvent) => win()?.webContents.send('claude:event', ev)
    const ctl = new AbortController()
    running.set(req.id, ctl)
    try {
      const client = new Anthropic({ apiKey: key })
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
  })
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
