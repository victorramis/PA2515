import { describe, expect, it } from 'vitest'
import { emptyData } from '@/data/seed'
import { defaultScenarios } from './pension-sim'
import { iskValue, linkedValue, setHolding, setIsk, setLinked, syncIsk, syncLinked } from './pension-map'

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
    syncIsk(d, TODAY)
    expect(iskValue(d)).toBe(0)
    expect(d.scenarios.a50.isk).toBe(0)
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

describe('Eget företag: likvida medel och onoterade aktier som ISK', () => {
  it('värden från planen syns på korten under Pension och i alla scenarier', () => {
    const d = fresh()
    setHolding(d, true)
    setLinked(d, 'hc', 150000, TODAY)
    setLinked(d, 'sh0', 2000000, TODAY)
    expect(linkedValue(d, 'hc')).toBe(150000)
    expect(linkedValue(d, 'sh0')).toBe(2000000)
    expect(Object.values(d.scenarios).every((s) => s.hc === 150000 && s.sh0 === 2000000)).toBe(true)
    const cash = d.privateAssets.find((a) => a.id === 'hold-cash')!
    expect(cash.sub).toBe(`Bolagskonto · uppdaterat ${TODAY}`)
    // Kortet hade inget värde ("ange värde"), så historiken börjar med det första angivna värdet.
    expect(cash.history).toEqual([{ date: TODAY, value: 150000 }])
  })

  it('äldre data: egna värden i planen flyttas till korten när eget företag finns', () => {
    const d = fresh()
    d.scenarios.a50.hc = 90000
    d.scenarios.a50.sh0 = 1500000
    setHolding(d, true)
    expect(linkedValue(d, 'hc')).toBe(90000)
    expect(linkedValue(d, 'sh0')).toBe(1500000)
    expect(d.scenarios.a45.sh0).toBe(1500000)
  })

  it('utan eget företag flyttas bolagets värden inte', () => {
    const d = fresh()
    d.scenarios.a50.hc = 90000
    syncLinked(d, TODAY)
    expect(d.privateAssets.some((a) => a.id === 'hold-cash')).toBe(false)
  })
})
