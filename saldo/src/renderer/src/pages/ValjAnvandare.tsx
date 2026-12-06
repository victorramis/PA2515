import { useState } from 'react'
import { Logo } from '@/components/layout/Sidebar'
import { Dialog } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Button } from '@/components/ui/primitives'
import { toastError, toastOk } from '@/components/ui/toast'
import { initials } from '@/lib/profiles'
import { isDark, isPrivateLocked, useStore } from '@/store'
import type { ProfileInfo } from '../../../shared/bridge'

/** Startskärm: välj användare, lägg till eller ta bort. Ingen extra inloggning. */
export function ValjAnvandare() {
  const { profiles, openProfile, openDemo, createProfile, removeProfile, setTheme, setIntro } = useStore()
  const hasDemo = profiles.some((p) => p.demo)
  const dark = useStore(isDark)
  const [adding, setAdding] = useState(profiles.length === 0)
  const [name, setName] = useState('')
  const [editing, setEditing] = useState(false)
  const [remove, setRemove] = useState<ProfileInfo | null>(null)
  const [busy, setBusy] = useState(false)

  const create = async () => {
    if (!name.trim() || busy) return
    setBusy(true)
    await createProfile(name.trim())
    setBusy(false)
  }

  return (
    <div className="flex h-full min-w-[1200px] flex-col bg-bg">
      <div className="drag flex h-[52px] flex-none items-center gap-2 px-[18px]">
        <span className="w-[70px]" />
        <span className="flex-1" />
        <Button onClick={() => setTheme(dark ? 'light' : 'dark')} aria-label={dark ? 'Byt till ljust läge' : 'Byt till mörkt läge'} className="w-7 justify-center p-0">
          <Icon name={dark ? 'sun' : 'moon'} size={15} />
        </Button>
      </div>
      <main className="flex flex-1 flex-col items-center justify-center gap-8 p-6 pb-24">
        <div className="flex flex-col items-center gap-3">
          <Logo size={44} />
          <h1 className="m-0 text-title1 font-semibold">{profiles.length ? 'Vem använder Saldo?' : 'Välkommen till Saldo'}</h1>
          <p className="m-0 text-text2">{profiles.length ? 'Varje användare har sina egna konton, transaktioner, pensioner och inställningar.' : 'Skapa en användare för att komma igång.'}</p>
        </div>

        <div className="flex max-w-[820px] flex-wrap justify-center gap-4">
          {profiles.map((p) => (
            <div key={p.id} className="relative">
              <button
                type="button"
                onClick={() => !editing && openProfile(p.id)}
                aria-label={editing ? undefined : `Öppna ${p.name}`}
                className="card flex h-full w-[168px] cursor-pointer flex-col items-center gap-2.5 px-4 pb-4 pt-5 text-text hover:border-accent disabled:cursor-default"
                disabled={editing}
              >
                <span aria-hidden="true" className="flex h-16 w-16 items-center justify-center rounded-full text-[22px] font-semibold text-white" style={{ background: p.color }}>
                  {initials(p.name)}
                </span>
                <span className="max-w-full truncate text-[14px] font-semibold">{p.name}</span>
                {p.demo && <span className="-mt-1.5 rounded-full bg-accent-soft px-2 py-px text-small font-medium text-accent">Exempeldata</span>}
                <span className="num text-small text-text3">{p.lastOpened ? `Senast ${p.lastOpened.slice(0, 10)}` : 'Inte öppnad än'}</span>
              </button>
              {editing && (
                <button
                  type="button"
                  aria-label={`Ta bort ${p.name}`}
                  title={`Ta bort ${p.name}`}
                  onClick={() => setRemove(p)}
                  className="absolute -right-2 -top-2 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-line bg-surface text-neg shadow-pop hover:bg-neg-soft"
                >
                  <Icon name="close" size={13} stroke={2.2} />
                </button>
              )}
            </div>
          ))}

          {!editing &&
            (adding ? (
              <form
                className="card flex w-[220px] flex-col gap-2.5 px-4 pb-4 pt-5"
                onSubmit={(e) => {
                  e.preventDefault()
                  create()
                }}
              >
                <label className="flex flex-col gap-1 text-label text-text2">
                  Namn på ny användare
                  <input className="f h-8 text-[14px]" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="T.ex. Anna" maxLength={40} />
                </label>
                <div className="flex gap-2">
                  {profiles.length > 0 && (
                    <Button className="flex-1 justify-center" onClick={() => (setAdding(false), setName(''))}>
                      Avbryt
                    </Button>
                  )}
                  <Button variant="primary" type="submit" className="flex-1 justify-center" disabled={!name.trim() || busy}>
                    Skapa
                  </Button>
                </div>
              </form>
            ) : (
              <button type="button" onClick={() => setAdding(true)} className="flex w-[168px] cursor-pointer flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-line bg-transparent px-4 pb-4 pt-5 text-text2 hover:border-accent hover:text-accent">
                <span aria-hidden="true" className="flex h-16 w-16 items-center justify-center rounded-full border border-dashed border-current text-[26px]">
                  +
                </span>
                <span className="text-[14px] font-semibold">Lägg till användare</span>
                <span className="text-small text-text3">&nbsp;</span>
              </button>
            ))}
        </div>

        <div className="flex items-center gap-2">
          {!editing && (
            <Button variant="ghost" onClick={() => setIntro('manual')} title="En kort film om vad Saldo kan och hur du kommer igång">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" /></svg>
              Se introduktionen
            </Button>
          )}
          {!hasDemo && !editing && (
            <Button
              variant="ghost"
              title="Skapar en användare med två års påhittad privatekonomi, för att visa vad Saldo kan"
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                await openDemo()
                setBusy(false)
              }}
            >
              Lägg till demoanvändare
            </Button>
          )}
          {profiles.length > 0 && (
            <Button variant="ghost" onClick={() => (setEditing(!editing), setAdding(false))}>
              {editing ? 'Klar' : 'Hantera användare'}
            </Button>
          )}
        </div>
      </main>

      <Dialog open={!!remove} onClose={() => setRemove(null)} title={remove ? `Ta bort ${remove.name}?` : ''}>
        {remove && (
          <>
            <p className="mb-[18px] mt-2 text-text2">Alla konton, transaktioner, regler, pensioner, inställningar och Enable Banking-nyckeln för {remove.name} tas bort från den här datorn. Det går inte att ångra. Exportera gärna först under Inställningar.</p>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setRemove(null)}>Avbryt</Button>
              <Button
                variant="danger"
                onClick={async () => {
                  const n = remove.name
                  // Har användaren låst sina privata delar krävs Touch ID även för att ta bort dem.
                  if (isPrivateLocked(remove.id) && window.saldo && !(await window.saldo.promptTouchId(`ta bort ${n}`, true))) {
                    toastError(`${n}s privata delar är låsta. Touch ID krävs för att ta bort användaren.`)
                    return
                  }
                  await removeProfile(remove.id)
                  setRemove(null)
                  if (useStore.getState().profiles.length === 0) {
                    setEditing(false)
                    setAdding(true)
                  }
                  toastOk(`${n} är borttagen`)
                }}
              >
                Ta bort {remove.name}
              </Button>
            </div>
          </>
        )}
      </Dialog>
    </div>
  )
}
