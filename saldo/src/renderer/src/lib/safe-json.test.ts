import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement, Fragment } from 'react'
import { checkBackup, safeParse } from './safe-json'
import { inline } from '@/components/ui/markdown'

describe('opålitlig JSON', () => {
  it('tar bort __proto__/constructor och förorenar inte prototyper', () => {
    const x = safeParse('{"a":1,"__proto__":{"polluted":true},"b":{"constructor":{"prototype":{"p":1}}}}') as Record<string, unknown>
    expect(x.a).toBe(1)
    expect(Object.getPrototypeOf(x)).toBe(Object.prototype)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(x.b).toEqual({})
  })
  it('begränsar storlek och djup', () => {
    expect(() => safeParse('[1]', { maxBytes: 2 })).toThrow(/stor/)
    expect(() => safeParse('[[[[1]]]]', { maxDepth: 2 })).toThrow(/djupt/)
  })
  it('kontrollerar säkerhetskopior', () => {
    expect(() => checkBackup({ version: 2, transactions: [] })).toThrow()
    expect(() => checkBackup({ version: 1, transactions: {} })).toThrow()
    expect(() => checkBackup({ version: 1, transactions: [], settings: 'x' })).toThrow()
    expect(() => checkBackup({ version: 1, transactions: [] })).not.toThrow()
  })
})

describe('Markdown från Claude (XSS)', () => {
  const html = (s: string) => renderToStaticMarkup(createElement(Fragment, null, ...inline(s)))
  it('gör bara https-adresser till länkar och escapar HTML', () => {
    expect(html('[klicka](javascript:alert(1))')).not.toContain('href')
    expect(html('[x](data:text/html,<script>alert(1)</script>)')).not.toMatch(/href|<script>/)
    expect(html('<img src=x onerror=alert(1)>')).not.toContain('<img')
    expect(html('[Skatteverket](https://www.skatteverket.se)')).toContain('href="https://www.skatteverket.se"')
    expect(html('[x](https://a.se" onmouseover="alert(1))')).not.toContain('onmouseover="')
  })
})
