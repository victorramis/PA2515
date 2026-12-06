/**
 * Små, strikta validerare för allt som kommer över IPC från gränssnittet. Gränssnittet behandlas som
 * opålitligt: varje argument kontrolleras mot typ, längd och mönster innan det används i main.
 * Okända fält i objekt avvisas. Inga beroenden.
 */

export class InvalidInput extends Error {}

export type Check<T> = (v: unknown, path: string) => T

const fail = (path: string, msg: string): never => {
  throw new InvalidInput(`${path}: ${msg}`)
}

export const v = {
  string:
    (o: { min?: number; max: number; pattern?: RegExp }): Check<string> =>
    (x, p) => {
      if (typeof x !== 'string') return fail(p, 'ska vara text')
      if (x.length < (o.min ?? 0) || x.length > o.max) return fail(p, `fel längd`)
      if (o.pattern && !o.pattern.test(x)) return fail(p, 'otillåtet format')
      return x
    },
  number:
    (o: { min: number; max: number; int?: boolean }): Check<number> =>
    (x, p) => {
      if (typeof x !== 'number' || !Number.isFinite(x)) return fail(p, 'ska vara ett tal')
      if (o.int && !Number.isInteger(x)) return fail(p, 'ska vara ett heltal')
      if (x < o.min || x > o.max) return fail(p, 'utanför tillåtet intervall')
      return x
    },
  bool: (): Check<boolean> => (x, p) => (typeof x === 'boolean' ? x : fail(p, 'ska vara sant/falskt')),
  literal:
    <T extends string>(...values: T[]): Check<T> =>
    (x, p) =>
      values.includes(x as T) ? (x as T) : fail(p, `ska vara något av ${values.join(', ')}`),
  optional:
    <T>(c: Check<T>): Check<T | undefined> =>
    (x, p) =>
      x === undefined ? undefined : c(x, p),
  array:
    <T>(item: Check<T>, o: { max: number }): Check<T[]> =>
    (x, p) => {
      if (!Array.isArray(x)) return fail(p, 'ska vara en lista')
      if (x.length > o.max) return fail(p, 'för många element')
      return x.map((e, i) => item(e, `${p}[${i}]`))
    },
  object:
    <S extends Record<string, Check<unknown>>>(shape: S): Check<{ [K in keyof S]: ReturnType<S[K]> }> =>
    (x, p) => {
      if (typeof x !== 'object' || x === null || Array.isArray(x)) return fail(p, 'ska vara ett objekt')
      const proto = Object.getPrototypeOf(x)
      if (proto !== Object.prototype && proto !== null) return fail(p, 'ska vara ett vanligt objekt')
      for (const k of Object.keys(x)) if (!Object.hasOwn(shape, k)) fail(`${p}.${k}`, 'okänt fält')
      const out = Object.create(null) as Record<string, unknown>
      for (const [k, c] of Object.entries(shape)) {
        const val = c((x as Record<string, unknown>)[k], `${p}.${k}`)
        if (val !== undefined) out[k] = val
      }
      return { ...out } as { [K in keyof S]: ReturnType<S[K]> }
    },
  /** Godtyckligt JSON-värde, med gräns för storlek (serialiserad längd) och djup. */
  json:
    (o: { maxBytes: number; maxDepth?: number }): Check<unknown> =>
    (x, p) => {
      let s: string
      try {
        s = JSON.stringify(x)
      } catch {
        return fail(p, 'kan inte serialiseras')
      }
      if (s === undefined || s.length > o.maxBytes) return fail(p, 'för stort')
      const depth = (y: unknown, d: number): void => {
        if (d > (o.maxDepth ?? 40)) fail(p, 'för djupt nästlat')
        if (y && typeof y === 'object') for (const z of Object.values(y)) depth(z, d + 1)
      }
      depth(x, 0)
      // Kopia utan prototyper eller getters från avsändaren.
      return JSON.parse(s)
    }
}

/** Kör en lista med kontroller mot argumenten till en IPC-kanal. Fler argument än väntat avvisas. */
export function checkArgs(args: unknown[], checks: Check<unknown>[]): unknown[] {
  if (args.length > checks.length) throw new InvalidInput('för många argument')
  return checks.map((c, i) => c(args[i], `arg${i}`))
}

// Vanliga mönster
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
export const SAFE_ID = /^[A-Za-z0-9._:-]{1,200}$/
