import { useMemo } from 'react'
import { useStore } from '@/store'
import { computeAlerts } from './alerts'
import { forecastMonth } from './forecast'
import { useCats } from './hooks'
import { isoDate } from './format'
import { detectRecurring } from './recurring'

/** Återkommande poster, månadens prognos och varningar, räknade en gång per dataändring. */
export function useInsights() {
  const d = useStore((s) => s.data!)
  const c = useCats()
  const today = isoDate(new Date())
  return useMemo(() => {
    const rec = detectRecurring(d, c, today)
    const fc = d.transactions.length ? forecastMonth(d, c, rec, today) : null
    const alerts = computeAlerts(d, c, rec, fc, today)
    return { rec, fc, alerts, today }
  }, [d, c, today])
}
