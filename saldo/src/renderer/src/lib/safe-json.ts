/**
 * JSON från filer som användaren väljer (säkerhetskopior, exporter) är opålitlig indata.
 * safeParse tar bort nycklar som kan förorena prototyper (__proto__, constructor, prototype),
 * begränsar storleken och djupet.
 */
const BAD = new Set(['__proto__', 'constructor', 'prototype'])

export function safeParse(text: string, o: { maxBytes?: number; maxDepth?: number } = {}): unknown {
  if (text.length > (o.maxBytes ?? 200 * 1024 * 1024)) throw new Error('Filen är för stor.')
  const value = JSON.parse(text, (k, v) => (BAD.has(k) ? undefined : v))
  const max = o.maxDepth ?? 64
  const walk = (x: unknown, d: number) => {
    if (d > max) throw new Error('Filen är för djupt nästlad.')
    if (x && typeof x === 'object') for (const y of Object.values(x)) walk(y, d + 1)
  }
  walk(value, 0)
  return value
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)

/** Grundkontroll av en säkerhetskopia från Saldo innan den ersätter datan. */
export function checkBackup(x: unknown): asserts x is Record<string, unknown> {
  if (!isObj(x) || x.version !== 1) throw new Error('Filen är ingen säkerhetskopia från Saldo.')
  for (const k of ['transactions', 'accounts', 'categories']) if (k in x && !Array.isArray(x[k])) throw new Error('Filen är ingen säkerhetskopia från Saldo.')
  if (!Array.isArray(x.transactions)) throw new Error('Filen är ingen säkerhetskopia från Saldo.')
  if ('settings' in x && !isObj(x.settings)) throw new Error('Filen är ingen säkerhetskopia från Saldo.')
}
