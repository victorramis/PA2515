import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/primitives'
import { Icon } from '@/components/ui/icon'
import { useStore } from '@/store'
import { Logo } from './Sidebar'

const MSG = {
  denied: '',
  unavailable: 'Touch ID går inte att använda just nu. Öppna locket på datorn eller använd ett tangentbord med Touch ID.',
  throttled: 'För många misslyckade försök. Vänta en stund och försök igen.'
} as const

export function LockScreen() {
  const unlock = useStore((s) => s.unlock)
  const switchUser = useStore((s) => s.switchUser)
  const [msg, setMsg] = useState('')
  const ask = async () => {
    const r = await unlock()
    setMsg(r === 'ok' ? '' : MSG[r])
  }
  useEffect(() => {
    ask()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <div className="drag flex h-full flex-col items-center justify-center gap-4 bg-bg">
      <Logo size={48} />
      <h1 className="m-0 text-title1 font-semibold">Saldo är låst</h1>
      <p className="m-0 text-text2">Lås upp med Touch ID för att visa din ekonomi.</p>
      {msg && <p className="m-0 max-w-[420px] text-center text-small text-neg" role="alert">{msg}</p>}
      <div className="flex gap-2">
        <Button variant="primary" onClick={ask} className="h-8">
          <Icon name="fingerprint" /> Lås upp med Touch ID
        </Button>
        <Button onClick={() => switchUser()} className="h-8">
          Byt användare
        </Button>
      </div>
    </div>
  )
}
