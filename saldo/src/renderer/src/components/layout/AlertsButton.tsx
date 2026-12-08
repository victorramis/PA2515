import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '@/components/ui/icon'
import { useInsights } from '@/lib/insights'
import { useStore } from '@/store'

/** Klockan i verktygsfältet: varningar som räknats fram ur datan. */
export function AlertsButton() {
  const { alerts } = useInsights()
  const update = useStore((s) => s.update)
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const nav = useNavigate()
  const important = alerts.filter((a) => a.level !== 'info').length

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const dismiss = (ids: string[]) => update((x) => (x.dismissedAlerts = [...new Set([...(x.dismissedAlerts ?? []), ...ids])].slice(-500)), ids.length > 1 ? 'Stäng alla varningar' : 'Stäng varning')

  return (
    <div ref={ref} className="no-drag relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={alerts.length ? `Varningar, ${alerts.length}` : 'Varningar'}
        title="Varningar"
        className="btn relative w-7 justify-center p-0"
      >
        <Icon name="bell" size={15} stroke={1.8} />
        {alerts.length > 0 && (
          <span className="num absolute -right-1.5 -top-1.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[10px] font-semibold text-white" style={{ background: important ? 'var(--warn)' : 'var(--accent)' }}>
            {alerts.length}
          </span>
        )}
      </button>
      {open && (
        <div role="dialog" aria-label="Varningar" className="absolute right-0 top-9 z-30 w-[380px] overflow-hidden rounded-xl border border-line bg-surface shadow-pop">
          <div className="flex items-center border-b border-line px-3.5 py-2.5">
            <span className="flex-1 text-[13px] font-semibold">Varningar</span>
            {alerts.length > 1 && (
              <button type="button" className="cursor-pointer border-0 bg-transparent p-0 text-label text-accent" onClick={() => dismiss(alerts.map((a) => a.id))}>
                Stäng alla
              </button>
            )}
          </div>
          <div className="max-h-[420px] overflow-auto">
            {alerts.length === 0 && <div className="px-3.5 py-5 text-center text-[12.5px] text-text2">Inga varningar just nu.</div>}
            {alerts.map((a) => (
              <div key={a.id} className="group flex items-start gap-2.5 border-b border-line px-3.5 py-2.5 last:border-b-0 hover:bg-surface2">
                <span className="mt-[5px] h-[7px] w-[7px] flex-none rounded-full" style={{ background: a.level === 'info' ? 'var(--accent)' : a.level === 'warn' ? 'var(--warn)' : 'var(--neg)' }} />
                <button
                  type="button"
                  className="min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-left text-text"
                  onClick={() => {
                    setOpen(false)
                    nav(a.to)
                  }}
                >
                  <span className="block text-[12.5px] font-medium">{a.title}</span>
                  <span className="num block text-label text-text2">{a.detail}</span>
                </button>
                <button type="button" aria-label={`Stäng: ${a.title}`} title="Stäng" className="cursor-pointer border-0 bg-transparent p-0.5 text-text3 hover:text-text" onClick={() => dismiss([a.id])}>
                  <Icon name="close" size={13} />
                </button>
              </div>
            ))}
          </div>
          <div className="border-t border-line px-3.5 py-2 text-label text-text3">
            Räknas fram på datorn ur dina transaktioner. Välj vilka varningar som visas under{' '}
            <button
              type="button"
              className="cursor-pointer border-0 bg-transparent p-0 text-label text-accent"
              onClick={() => {
                setOpen(false)
                nav('/installningar#varningar')
              }}
            >
              Inställningar
            </button>
            .
          </div>
        </div>
      )}
    </div>
  )
}
