/** Kontraktet för Claude-chatten mellan gränssnittet och main-processen. API-nyckeln stannar i main. */
import type { BetaMessage, BetaMessageParam } from '@anthropic-ai/sdk/resources/beta/messages/messages'

export type ClaudeModel = 'claude-opus-5-5' | 'claude-sonnet-5-5'
export type ClaudeEffort = 'low' | 'medium' | 'high'

export interface ClaudeToolSpec {
  name: string
  description: string
  input_schema: { type: 'object'; properties: Record<string, unknown>; required: string[]; additionalProperties: false }
}

export interface ClaudeTurnRequest {
  /** Id för att koppla ihop strömmade händelser och kunna avbryta. */
  id: string
  model: ClaudeModel
  effort: ClaudeEffort
  system: string
  tools: ClaudeToolSpec[]
  webSearch: boolean
  messages: BetaMessageParam[]
}

/** Strömmade händelser medan Claude svarar. */
export type ClaudeEvent =
  | { id: string; kind: 'text'; text: string }
  | { id: string; kind: 'thinking'; text: string }
  | { id: string; kind: 'tool'; name: string }

export type ClaudeErrorCode = 'nokey' | 'auth' | 'rate' | 'overloaded' | 'network' | 'aborted' | 'bad' | 'other'

export type ClaudeTurnResult = { ok: true; message: BetaMessage } | { ok: false; code: ClaudeErrorCode; error: string }

export interface ClaudeKeyStatus {
  configured: boolean
  /** Sista tecknen i nyckeln, för att känna igen den. */
  hint?: string
}
