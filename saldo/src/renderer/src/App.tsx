import { useEffect } from 'react'
import { HashRouter, Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Toaster } from 'sonner'
import { CommandPalette } from '@/components/layout/CommandPalette'
import { LockScreen } from '@/components/layout/LockScreen'
import { isSharedPath, PrivateLocked, usePrivateLock } from '@/components/layout/PrivateLock'
import { Sidebar } from '@/components/layout/Sidebar'
import { reportSync, toastOk } from '@/components/ui/toast'
import { isDark, listenToMain, useStore } from '@/store'
import { FragaClaude } from '@/pages/FragaClaude'
import { Hjalp } from '@/pages/Hjalp'
import { Aterkommande } from '@/pages/Aterkommande'
import { Prognos } from '@/pages/Prognos'
import { Formogenhet } from '@/pages/Formogenhet'
import { Lan } from '@/pages/Lan'
import { Rapport } from '@/pages/Rapport'
import { IntroVideo } from '@/components/intro/IntroVideo'
import { Oversikt } from '@/pages/Oversikt'
import { Transaktioner } from '@/pages/Transaktioner'
import { AttGranska } from '@/pages/AttGranska'
import { Analys, AnalysView } from '@/pages/Analys'
import { Kategorier } from '@/pages/Kategorier'
import { Konton } from '@/pages/Konton'
import { Import } from '@/pages/Import'
import { PensionOversikt } from '@/pages/PensionOversikt'
import { PensionPlanera } from '@/pages/PensionPlanera'
import { MinPension } from '@/pages/MinPension'
import { KomIgang } from '@/pages/KomIgang'
import { Gemensamt } from '@/pages/Gemensamt'
import { GemensamtFordelning } from '@/pages/GemensamtFordelning'
import { GemensamtKategorier } from '@/pages/GemensamtKategorier'
import { Installningar } from '@/pages/Installningar'
import { ValjAnvandare } from '@/pages/ValjAnvandare'

const IDLE: Record<string, number> = { '5 minuter': 5, '15 minuter': 15, '1 timme': 60 }

function Shell() {
  const nav = useNavigate()
  const { setPalette, toggleHide, undo } = useStore()
  const touchId = useStore((s) => s.data?.settings.touchId)
  const lockAfter = useStore((s) => s.data?.settings.lockAfter ?? '5 minuter')
  const lock = useStore((s) => s.lock)
  const loc = useLocation()
  const privateLocked = useStore((s) => s.privateLocked)
  const hasHousehold = useStore((s) => !!s.data?.household)
  const priv = usePrivateLock()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)
      if (!e.metaKey && !e.ctrlKey) return
      const k = e.key.toLowerCase()
      if (k === 'k') {
        e.preventDefault()
        setPalette(true)
      } else if (k === 'i') {
        e.preventDefault()
        nav('/import')
      } else if (k === ',') {
        e.preventDefault()
        nav('/installningar')
      } else if (e.key === '?') {
        e.preventDefault()
        nav('/hjalp')
      } else if (k === 'h' && e.shiftKey) {
        e.preventDefault()
        toggleHide()
      } else if (k === 'z' && !e.shiftKey && !typing) {
        e.preventDefault()
        const l = undo()
        if (l) toastOk(`Ångrade: ${l}`)
      } else if (k === 'n' && e.shiftKey) {
        e.preventDefault()
        nav('/kategorier?ny=1')
      } else if (k === 'l' && !e.shiftKey) {
        e.preventDefault()
        if (!useStore.getState().privateLocked) priv.lock()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [nav, setPalette, toggleHide, undo, priv])

  // Automatisk banksynk medan appen är öppen (bara riktiga kopplingar via Enable Banking).
  const syncEvery = useStore((s) => s.data?.settings.syncEvery)
  useEffect(() => {
    const hours = syncEvery === 'Var 6:e timme' || syncEvery === 'Varje timme' ? 6 : syncEvery === 'Var 12:e timme' ? 12 : 0
    if (!hours || !window.saldo) return
    const check = () => {
      const st = useStore.getState()
      const accs = st.data?.accounts.filter((a) => a.eb && !a.syncError) ?? []
      if (!accs.length || st.syncing) return
      const oldest = Math.min(...accs.map((a) => (a.updatedAt ? new Date(a.updatedAt).getTime() : 0)))
      if (Date.now() - oldest >= hours * 3600000) st.sync().then(reportSync)
    }
    const first = setTimeout(check, 5000)
    const t = setInterval(check, 10 * 60000)
    return () => (clearTimeout(first), clearInterval(t))
  }, [syncEvery])

  // Lås efter inaktivitet (bara i Electron med Touch ID påslaget).
  useEffect(() => {
    if (!touchId || !window.saldo) return
    let t: ReturnType<typeof setTimeout>
    const reset = () => {
      clearTimeout(t)
      t = setTimeout(() => void lock('idle'), (IDLE[lockAfter] ?? 5) * 60000)
    }
    const ev = ['mousemove', 'keydown', 'mousedown', 'wheel']
    ev.forEach((x) => window.addEventListener(x, reset))
    reset()
    return () => {
      clearTimeout(t)
      ev.forEach((x) => window.removeEventListener(x, reset))
    }
  }, [touchId, lockAfter, lock])

  return (
    <div className="app-shell flex h-full min-w-[1200px] overflow-hidden bg-bg">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        {privateLocked && !isSharedPath(loc.pathname, hasHousehold) ? <PrivateLocked /> : <Outlet />}
      </div>
      <CommandPalette />
    </div>
  )
}

// Windows-versionen: egen titelrad med systemets knappar till höger (se globals.css).
if (window.saldo?.platform === 'win32') document.documentElement.classList.add('win')

export function App() {
  const { ready, data, onboarded, locked, init, setSystemDark, profile, intro, setIntro } = useStore()
  const dark = useStore(isDark)

  useEffect(() => listenToMain(), [])

  useEffect(() => {
    init()
    if (window.saldo) return window.saldo.onSystemTheme((t) => setSystemDark(t === 'dark'))
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const h = () => setSystemDark(mq.matches)
    mq.addEventListener('change', h)
    return () => mq.removeEventListener('change', h)
  }, [init, setSystemDark])

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    if (window.saldo?.platform === 'win32') window.saldo.windowTheme(dark ? 'dark' : 'light').catch(() => undefined)
  }, [dark])

  if (!ready) return null
  return (
    <HashRouter>
      {intro && <IntroVideo firstRun={intro === 'first'} onClose={() => setIntro(null)} />}
      <Toaster position="bottom-center" theme={dark ? 'dark' : 'light'} toastOptions={{ style: { background: 'var(--toast)', color: 'var(--toastText)', border: 0, fontSize: 13 } }} />
      {!profile ? (
        <ValjAnvandare />
      ) : locked ? (
        <LockScreen />
      ) : !data || !onboarded ? (
        <KomIgang />
      ) : (
        <Routes>
          <Route element={<Shell />}>
            <Route path="/" element={<Oversikt />} />
            <Route path="/transaktioner" element={<Transaktioner />} />
            <Route path="/granska" element={<AttGranska />} />
            <Route path="/analys" element={<Analys />} />
            <Route path="/rapport" element={<Rapport />} />
            <Route path="/aterkommande" element={<Aterkommande />} />
            <Route path="/prognos" element={<Prognos />} />
            <Route path="/formogenhet" element={<Formogenhet />} />
            <Route path="/lan" element={<Lan />} />
            <Route path="/kategorier" element={<Kategorier />} />
            <Route path="/konton" element={<Konton />} />
            <Route path="/import" element={<Import />} />
            <Route path="/pension" element={<PensionOversikt />} />
            <Route path="/pension/planera" element={<PensionPlanera />} />
            <Route path="/pension/hamta" element={<MinPension />} />
            <Route path="/gemensamt" element={<Gemensamt />} />
            <Route path="/gemensamt/analys" element={<AnalysView key="gemensamt" scope="shared" />} />
            <Route path="/gemensamt/kategorier" element={<GemensamtKategorier />} />
            <Route path="/gemensamt/fordelning" element={<GemensamtFordelning />} />
            <Route path="/fraga" element={<FragaClaude />} />
            <Route path="/installningar" element={<Installningar />} />
            <Route path="/hjalp" element={<Hjalp />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      )}
    </HashRouter>
  )
}
