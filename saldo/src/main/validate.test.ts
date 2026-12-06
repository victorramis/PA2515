import { describe, expect, it } from 'vitest'
import { checkArgs, InvalidInput, UUID, v } from './validate'

describe('IPC-validering', () => {
  it('avvisar fel typer, längder och mönster', () => {
    const id = v.string({ max: 36, pattern: UUID })
    expect(() => id(42, 'a')).toThrow(InvalidInput)
    expect(() => id('../../etc/passwd', 'a')).toThrow(InvalidInput)
    expect(id('123e4567-e89b-12d3-a456-426614174000', 'a')).toBe('123e4567-e89b-12d3-a456-426614174000')
    expect(() => v.string({ max: 3 })('abcd', 'a')).toThrow(/längd/)
    expect(() => v.number({ min: 0, max: 10, int: true })(1.5, 'a')).toThrow(/heltal/)
    expect(() => v.number({ min: 0, max: 10 })(Number.NaN, 'a')).toThrow()
    expect(() => v.literal('a', 'b')('c', 'x')).toThrow()
  })

  it('avvisar okända fält, prototyper och för många element', () => {
    const o = v.object({ a: v.string({ max: 5 }) })
    expect(() => o({ a: 'x', b: 1 }, 'o')).toThrow(/okänt fält/)
    expect(() => o(Object.assign(Object.create({ evil: 1 }), { a: 'x' }), 'o')).toThrow(/vanligt objekt/)
    expect(() => o(JSON.parse('{"a":"x","__proto__":{"polluted":1}}'), 'o')).toThrow(/okänt fält/)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(() => v.array(v.bool(), { max: 2 })([true, true, true], 'l')).toThrow(/många/)
  })

  it('begränsar JSON i storlek och djup och returnerar en ren kopia', () => {
    const j = v.json({ maxBytes: 100, maxDepth: 3 })
    expect(() => j('x'.repeat(200), 'j')).toThrow(/stort/)
    expect(() => j({ a: { b: { c: { d: { e: 1 } } } } }, 'j')).toThrow(/djupt/)
    const src = { a: 1 }
    const out = j(src, 'j')
    expect(out).toEqual(src)
    expect(out).not.toBe(src)
  })

  it('avvisar extra argument', () => {
    expect(() => checkArgs([1, 2], [v.number({ min: 0, max: 5 })])).toThrow(/argument/)
    expect(checkArgs([], [v.optional(v.bool())])).toEqual([undefined])
  })
})
