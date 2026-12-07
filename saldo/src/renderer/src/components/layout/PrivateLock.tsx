import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Topbar } from '@/components/layout/Topbar'
import { Icon } from '@/components/ui/icon'
import { Button } from '@/components/ui/primitives'
import { toastError, toastOk } from '@/components/ui/toast'
import { useStore } from '@/store'

/** Sidor i den gemensamma ekonomin, som går att använda när de privata delarna är låsta. */
export const isSharedPath = (path: string, hasHousehold: boolean) => path.startsWith('/gemensamt') || path === '/fraga' || path === '/hjalp' || (hasHousehold && path === '/import')

const UNAVAILABLE = 'Touch ID går inte att använda just nu. Öppna locket på datorn eller använd ett tangentbord med Touch ID.'

/** Lås och lås upp de privata delarna, med meddelanden. */
export function usePrivateLock() {
  const lockPrivate = useStore((s) => s.lockPrivate)
  const unlockPrivate = useStore((s) => s.unlockPrivate)
  const nav = useNavigate()
  const loc = useLocation()
  return {
    lock: async () => {
      if (!(await lockPrivate())) return toastError(`De privata delarna kan inte låsas. ${UNAVAILABLE}`)
      // Även från Import: en påbörjad inläsning till din egen ekonomi ska inte ligga kvar på skärmen.
      if (!loc.pathname.startsWith('/gemensamt')) nav('/gemensamt')
      toastOk('De privata delarna är låsta. Touch ID krävs för att öppna dem.')
    },
    unlock: async (): Promise<'ok' | 'denied' | 'unavailable'> => {
      const r = await unlockPrivate()
      if (r === 'unavailable') toastError(UNAVAILABLE)
      return r
    }
  }
}

/** Visas i stället för en privat sida när de privata delarna är låsta. */
export function PrivateLocked() {
  const { unlock } = usePrivateLock()
  const name = useStore((s) => s.data?.household?.myName ?? s.profile?.name ?? '')
  const [msg, setMsg] = useState('')
  return (
    <>
      <Topbar title="Låst" />
      <main className="flex flex-1 items-center justify-center overflow-auto p-7">
        <section aria-label="Privata delar låsta" className="flex max-w-[440px] flex-col items-center gap-3 text-center">
          <span aria-hidden="true" className="flex h-14 w-14 items-center justify-center rounded-full bg-accent-soft text-accent">
            <Icon name="lock" size={26} stroke={1.8} />
          </span>
          <h2 className="m-0 text-title2 font-semibold">De privata delarna är låsta</h2>
          <p className="m-0 text-text2">
            {name ? `${name}s` : 'Din'} översikt, transaktioner, konton, analys, pension och inställningar visas först efter Touch ID. Den gemensamma ekonomin går att använda som vanligt.
          </p>
          <div className="mt-2 flex gap-2">
            <Button
              variant="primary"
              onClick={async () => {
                const r = await unlock()
                setMsg(r === 'denied' ? 'Touch ID godkändes inte.' : '')
              }}
            >
              <Icon name="fingerprint" size={15} /> Lås upp med Touch ID
            </Button>
            <Link className="btn" to="/gemensamt">
              Till gemensam ekonomi
            </Link>
          </div>
          {msg && (
            <p role="alert" className="m-0 text-[12.5px] text-neg">
              {msg}
            </p>
          )}
        </section>
      </main>
    </>
  )
}
