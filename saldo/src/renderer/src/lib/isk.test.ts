import { describe, expect, it } from 'vitest'
import { emptyData } from '@/data/seed'
import { defaultScenarios } from './pension-sim'
import { iskValue, setIsk, syncIsk } from './pension-map'

const TODAY = '2026-12-24'
const fresh = () => {
  const d = emptyData(TODAY)
  d.scenarios = defaultScenarios()
  d.privateAssets = []
  return d
}

describe('ISK: ett värde för Pension och pensionsplanen', () => {
  it('värdet från planen syns under Pension och i alla scenarier', () => {
    const d = fresh()
    setIsk(d, 250000, TODAY)
    expect(iskValue(d)).toBe(250000)
    expect(Object.values(d.scenarios).every((s) => s.isk === 250000)).toBe(true)
    expect(d.privateAssets[0]).toMatchObject({ id: 'isk', name: 'ISK', value: 250000 })
  })

  it('värdet från Pension används i planen, med historik och bank', () => {
    const d = fresh()
    setIsk(d, 100000, '2026-12-01', 'Testbanken')
    setIsk(d, 120000, TODAY)
    const a = d.privateAssets.find((x) => x.id === 'isk')!
    expect(a.history).toEqual([{ date: '2026-12-01', value: 100000 }, { date: TODAY, value: 120000 }])
    expect(a.sub).toBe(`Testbanken · uppdaterat ${TODAY}`)
    expect(d.scenarios.a45.isk).toBe(120000)
  })

  it('äldre data: ett eget värde i ett scenario flyttas till Pension, exemplets värde gör det inte', () => {
    const d = fresh()
    expect(syncIsk(d, TODAY)).toBe(false)
    expect(iskValue(d)).toBe(0)
    d.scenarios.a50.isk = 333000
    expect(syncIsk(d, TODAY)).toBe(true)
    expect(iskValue(d)).toBe(333000)
    expect(d.scenarios.a60.isk).toBe(333000)
  })

  it('scenarier som skiljer sig från Pension rättas', () => {
    const d = fresh()
    setIsk(d, 50000, TODAY)
    d.scenarios.a60.isk = 1
    expect(syncIsk(d, TODAY)).toBe(true)
    expect(d.scenarios.a60.isk).toBe(50000)
  })
})
