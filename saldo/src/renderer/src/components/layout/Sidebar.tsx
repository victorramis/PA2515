import { NavLink, useLocation } from 'react-router-dom'
import { usePrivateLock } from '@/components/layout/PrivateLock'
import { Icon, type IconName } from '@/components/ui/icon'
import { toastOk } from '@/components/ui/toast'
import { needsReview } from '@/lib/categorize'
import { useStore } from '@/store'
import { initials } from '@/lib/profiles'

interface Item {
  to: string
  label: string
  icon: IconName
  badge?: number
  match?: (p: string) => boolean
}

function NavItem({ it, locked = false }: { it: Item; locked?: boolean }) {
  const loc = useLocation()
  const on = it.match ? it.match(loc.pathname) : loc.pathname === it.to
  return (
    <NavLink
      to={it.to}
      aria-current={on ? 'page' : undefined}
      className="flex h-[30px] items-center gap-2.5 rounded-md px-2.5 text-[13px] no-underline"
      style={{ background: on ? 'var(--accentSoft)' : 'transparent', color: on ? 'var(--accent)' : locked ? 'var(--text3)' : 'var(--text)', fontWeight: on ? 600 : 400 }}
    >
      <Icon name={it.icon} />
      <span className="flex-1">{it.label}</span>
      {locked ? (
        <span aria-label="låst" className="flex text-text3">
          <Icon name="lock" size={12} />
        </span>
      ) : !!it.badge && (
        <span className="num inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1.5 text-[11px] font-semibold text-accent-text">{it.badge}</span>
      )}
    </NavLink>
  )
}

export function Logo({ size = 26 }: { size?: number }) {
  return (
    <div aria-hidden="true" className="flex flex-none items-end justify-center gap-[3px] rounded-[7px] bg-accent" style={{ width: size, height: size, paddingBottom: size * 0.23 }}>
      {[6, 10, 14].map((h) => (
        <span key={h} className="w-[3px] rounded-[1px] bg-accent-text" style={{ height: (h * size) / 26 }} />
      ))}
    </div>
  )
}

/** Låser de privata delarna (allt utom Gemensamt), eller låser upp dem med Touch ID. */
function PrivateLockButton() {
  const locked = useStore((s) => s.privateLocked)
  const { lock, unlock } = usePrivateLock()
  return (
    <button
      type="button"
      onClick={() => (locked ? unlock().then((r) => r === 'ok' && toastOk('De privata delarna är upplåsta')) : lock())}
      title={locked ? 'Lås upp med Touch ID' : 'Lås allt utom den gemensamma ekonomin. Touch ID krävs för att öppna igen.'}
      className="flex h-[30px] w-full cursor-pointer items-center gap-2.5 rounded-md border-0 px-2.5 text-left text-[13px] hover:bg-[color-mix(in_srgb,var(--text)_6%,transparent)]"
      style={{ background: locked ? 'var(--accentSoft)' : undefined, color: locked ? 'var(--accent)' : 'var(--text)', fontWeight: locked ? 600 : 400 }}
    >
      <Icon name={locked ? 'fingerprint' : 'lock'} />
      <span className="flex-1">{locked ? 'Lås upp privata delar' : 'Lås privata delar'}</span>
    </button>
  )
}

export function Sidebar() {
  const queue = useStore((s) => s.data?.transactions.filter(needsReview).length ?? 0)
  const privateLocked = useStore((s) => s.privateLocked)
  const hasHousehold = useStore((s) => !!s.data?.household)
  const profile = useStore((s) => s.profile)
  const switchUser = useStore((s) => s.switchUser)
  const main: Item[] = [
    { to: '/', label: 'Översikt', icon: 'overview' },
    { to: '/transaktioner', label: 'Transaktioner', icon: 'list' },
    { to: '/granska', label: 'Att granska', icon: 'inbox', badge: queue },
    { to: '/analys', label: 'Analys', icon: 'chart' },
    { to: '/rapport', label: 'Månadsrapport', icon: 'report' },
    { to: '/kategorier', label: 'Kategorier', icon: 'tag' },
    { to: '/konton', label: 'Konton', icon: 'bank' },
    { to: '/import', label: 'Import', icon: 'download' }
  ]
  const plan: Item[] = [
    { to: '/prognos', label: 'Prognos', icon: 'trend' },
    { to: '/aterkommande', label: 'Återkommande', icon: 'repeat' },
    { to: '/formogenhet', label: 'Nettoförmögenhet', icon: 'wallet' },
    { to: '/lan', label: 'Lån', icon: 'house' }
  ]
  const pension: Item[] = [
    { to: '/pension', label: 'Översikt', icon: 'pie', match: (p) => p === '/pension' || p === '/pension/hamta' },
    { to: '/pension/planera', label: 'Planera', icon: 'sliders' }
  ]
  const shared: Item[] = [
    { to: '/gemensamt', label: 'Avräkning', icon: 'people' },
    { to: '/gemensamt/analys', label: 'Analys', icon: 'chart' },
    { to: '/gemensamt/kategorier', label: 'Kategorier', icon: 'tag' },
    { to: '/gemensamt/fordelning', label: 'Fördelning', icon: 'scale' }
  ]
  return (
    <nav
      aria-label="Huvudnavigering"
      className="drag flex h-full w-[232px] flex-none flex-col border-r border-line"
      style={{ background: 'var(--side)', backdropFilter: 'blur(30px) saturate(1.6)', WebkitBackdropFilter: 'blur(30px) saturate(1.6)' }}
    >
      {/* Trafikljusen ritas av macOS (titleBarStyle hiddenInset). */}
      <div className="h-[52px] flex-none" />
      <button
        type="button"
        onClick={() => switchUser()}
        title="Byt användare"
        aria-label={`Användare ${profile?.name ?? ''}. Byt användare`}
        className="mx-2.5 mb-3 flex items-center gap-2.5 rounded-lg border-0 bg-transparent px-2 py-1.5 text-left text-text hover:bg-[color-mix(in_srgb,var(--text)_6%,transparent)]"
      >
        <Logo />
        <div className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="text-[14px] font-[650]">Saldo</span>
          <span className="truncate text-small text-text2">{profile?.name ?? ''}{profile?.demo && !/demo/i.test(profile.name) ? ' (demo)' : ''} · byt användare</span>
        </div>
        {profile && (
          <span aria-hidden="true" className="flex h-6 w-6 flex-none items-center justify-center rounded-full text-[10px] font-semibold text-white" style={{ background: profile.color }}>
            {initials(profile.name)}
          </span>
        )}
      </button>
      <div className="flex flex-1 flex-col gap-px overflow-auto px-2.5">
        {main.map((it) => (
          <NavItem key={it.to} it={it} locked={privateLocked && !(it.to === '/import' && hasHousehold)} />
        ))}
        <div className="px-2.5 pb-1.5 pt-4 text-[11px] font-semibold tracking-[.02em] text-text3">Planering</div>
        {plan.map((it) => (
          <NavItem key={it.to} it={it} locked={privateLocked} />
        ))}
        <div className="px-2.5 pb-1.5 pt-4 text-[11px] font-semibold tracking-[.02em] text-text3">Pension</div>
        {pension.map((it) => (
          <NavItem key={it.to} it={it} locked={privateLocked} />
        ))}
        <div className="px-2.5 pb-1.5 pt-4 text-[11px] font-semibold tracking-[.02em] text-text3">Gemensamt</div>
        {shared.map((it) => (
          <NavItem key={it.to} it={it} />
        ))}
      </div>
      <div className="flex flex-col gap-px border-t border-line p-2.5">
        <NavItem it={{ to: '/fraga', label: 'Fråga Claude', icon: 'sparkle' }} />
        <PrivateLockButton />
        <NavItem it={{ to: '/installningar', label: 'Inställningar', icon: 'gear' }} locked={privateLocked} />
        <NavItem it={{ to: '/hjalp', label: 'Hjälp', icon: 'help' }} />
      </div>
    </nav>
  )
}
