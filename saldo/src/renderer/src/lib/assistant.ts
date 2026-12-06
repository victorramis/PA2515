import type { BetaUsage } from '@anthropic-ai/sdk/resources/beta/messages/messages'
import type { ClaudeModel } from '../../../shared/claude'
import type { SaldoBridge } from '../../../shared/bridge'
import type { AppData, AssistantSettings } from './types'

export const DEFAULT_ASSISTANT: AssistantSettings = { enabled: false, model: 'claude-opus-5-5', webSearch: true, anonymize: false }
export const assistantSettings = (d: AppData | null): AssistantSettings => ({ ...DEFAULT_ASSISTANT, ...d?.settings.assistant })

export const MODEL_LABEL: Record<ClaudeModel, string> = { 'claude-opus-5-5': 'Claude Opus 5.5', 'claude-sonnet-5-5': 'Claude Sonnet 5.5' }

/** Bryggan till main-processen. I webbversionen finns den inte (utom en låtsasversion i utvecklingsläge för tester). */
export function claudeApi(): SaldoBridge['claude'] | undefined {
  if (window.saldo?.claude) return window.saldo.claude
  if ((import.meta as { env?: { DEV?: boolean } }).env?.DEV) return (window as unknown as { __saldoClaudeMock?: SaldoBridge['claude'] }).__saldoClaudeMock
  return undefined
}

/**
 * Systemprompten. Den ändras bara när datumet, låset eller den gemensamma ekonomin ändras, så att den
 * kan cachas mellan frågorna.
 */
export function systemPrompt(o: { today: string; locked: boolean; household: boolean; anonymize: boolean; webSearch: boolean }): string {
  const parts = [
    'Du är en kunnig och rak rådgivare för privatekonomi inbyggd i Saldo, en svensk app för privatekonomi och pensionsplanering på användarens Mac. Du hjälper användaren att förstå sin ekonomi och resonera kring strategier: budget, sparande, buffert, lån och amortering, ISK och fonder, pension och den gemensamma ekonomin med sambon.',
    `Dagens datum är ${o.today}. Svara alltid på svenska.`,
    'Använd verktygen för att hämta användarens siffror innan du uttalar dig om dem, och gissa aldrig belopp. Hämta bara det som behövs för frågan. Säg till om data saknas eller ser ofullständig ut (t.ex. innevarande månad som inte är slut, eller många okategoriserade transaktioner).',
    'Skriv belopp som i Sverige: 12 500 kr. Var konkret och utgå från användarens egna siffror. Visa uträkningen kort när du räknar. Använd korta stycken, punktlistor och små tabeller i Markdown när det gör svaret tydligare, men skriv inte längre än frågan kräver.',
    'Du är inte en licensierad finansiell rådgivare. Ge ändå tydliga resonemang och förslag. Vid stora eller oåterkalleliga beslut (t.ex. lån, bostadsköp, uttag av pension) nämner du kort vad som är osäkert och vad som är värt att kontrollera, utan att upprepa förbehåll i varje svar.'
  ]
  if (o.locked)
    parts.push('Användarens privata delar är låsta i appen. Du har bara tillgång till den gemensamma ekonomin och räkneverktyget. Om frågan gäller den privata ekonomin: säg att användaren behöver låsa upp de privata delarna med Touch ID först.')
  else parts.push('Du har tillgång till användarens privata ekonomi (konton, transaktioner, kategorier, pension och scenarier)' + (o.household ? ' och den gemensamma ekonomin med sambon.' : '. Någon gemensam ekonomi är inte startad.'))
  if (o.household) parts.push('I den gemensamma ekonomin delas kostnaderna efter inkomst efter skatt, 50/50 eller bärs av en person. Avräkningen visar vem som ska betala vem varje månad.')
  if (o.anonymize) parts.push('Personerna i den gemensamma ekonomin kallas Du och Sambon. Fråga inte efter deras namn.')
  if (o.webSearch) parts.push('Du kan söka på webben efter aktuella regler, skatter, räntor och avgifter. Använd i första hand officiella källor som Skatteverket, Pensionsmyndigheten, Konsumentverket och Finansinspektionen. Skicka aldrig användarens belopp eller personuppgifter i sökfrågorna.')
  return parts.join('\n\n')
}

/** Ungefärligt pris i USD per miljon tokens: in, ut, cacheläsning. */
const PRICE: Record<ClaudeModel, [number, number, number]> = { 'claude-opus-5-5': [4, 20, 0.2], 'claude-sonnet-5-5': [2, 10, 0.1] }
const USD_SEK = 10.5

/** Ungefärlig kostnad i kronor för ett anrop. Webbsökningar kostar 10 USD per tusen. */
export function costKr(model: string, u: BetaUsage): number {
  const [pi, po, pc] = PRICE[model as ClaudeModel] ?? PRICE['claude-opus-5-5']
  const usd =
    (u.input_tokens * pi + (u.cache_creation_input_tokens ?? 0) * pi * 1.25 + (u.cache_read_input_tokens ?? 0) * pc + u.output_tokens * po) / 1e6 +
    (u.server_tool_use?.web_search_requests ?? 0) * 0.01
  return usd * USD_SEK
}
