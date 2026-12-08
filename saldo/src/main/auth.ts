import { powerMonitor, systemPreferences, type WebContents } from 'electron'
import { secLog } from './seclog'
import { Denied } from './security'
import { activeProfile, getEntry, security, updateEntry, type ProfileSecurity } from './profiles'

/**
 * Låset avgörs i main, inte i gränssnittet.
 *
 * - En användare med "Lås med Touch ID" öppnas låst; datan dekrypteras och skickas till gränssnittet
 *   först när main själv har fått godkänt av Touch ID.
 * - Main låser efter inaktivitet (systemets inaktivitetstid), när skärmen låses och vid viloläge.
 *   Gränssnittet släpper då datan ur minnet.
 * - När Touch ID en gång fungerat för användaren på den här datorn godtas inte att det "saknas"
 *   (t.ex. stängt lock) – då förblir appen låst tills Touch ID går att använda igen. Annars skulle
 *   låset gå att kringgå. Utan Touch ID-hårdvara ger låset inget skydd (det dokumenteras).
 * - Upprepade misslyckanden ger en ökande väntetid.
 * - Känsliga åtgärder (ta bort användare, nycklar, export) kräver Touch ID på nytt om låset är på.
 */

const GRACE_MS = 3000
const RECENT_MS = 60_000

let locked = false
let lockedAt = 0
let failures = 0
let blockedUntil = 0
let lastAuthAt = 0
let owner: () => WebContents | null = () => null

export type AuthResult = 'ok' | 'denied' | 'unavailable' | 'throttled'

export const isLocked = () => locked

export function setAuthOwner(fn: () => WebContents | null) {
  owner = fn
}

const touchIdAvailable = () => process.platform === 'darwin' && systemPreferences.canPromptTouchID()

async function promptTouchId(reason: string): Promise<'ok' | 'denied' | 'unavailable'> {
  if (!touchIdAvailable()) return 'unavailable'
  try {
    await systemPreferences.promptTouchID(reason)
    return 'ok'
  } catch {
    return 'denied'
  }
}

/**
 * Bekräftar att det är användaren. Utan krav på Touch ID godkänns det direkt.
 * strict: Touch ID måste användas även om det aldrig fungerat förut (t.ex. för det privata låset).
 */
export async function verify(id: string, reason: string, o: { strict?: boolean; force?: boolean } = {}): Promise<AuthResult> {
  const entry = getEntry(id)
  if (!entry) return 'denied'
  const sec = security(entry)
  if (!sec.requireAuth && !o.force) return 'ok'
  if (Date.now() < blockedUntil) {
    secLog('auth.throttled', {})
    return 'throttled'
  }
  const r = await promptTouchId(reason)
  if (r === 'ok') {
    failures = 0
    lastAuthAt = Date.now()
    if (!sec.touchIdBound) updateEntry(id, (p) => (p.security = { ...security(p), touchIdBound: true }))
    secLog('auth.success', { reason: reason.slice(0, 40) })
    return 'ok'
  }
  if (r === 'unavailable') {
    // strict gäller bara på Mac: på Windows och Linux finns ingen Touch ID att kräva, och då skulle
    // till exempel de privata delarna aldrig gå att låsa upp.
    if (sec.touchIdBound || (o.strict && process.platform === 'darwin')) {
      secLog('auth.touchid-unavailable', { bound: sec.touchIdBound })
      return 'unavailable'
    }
    // Datorn har aldrig kunnat använda Touch ID för den här användaren: låset kan inte skydda här.
    secLog('auth.no-touchid-hardware', {})
    lastAuthAt = Date.now()
    return 'ok'
  }
  failures++
  if (failures >= 5) blockedUntil = Date.now() + Math.min(15 * 60_000, 30_000 * 2 ** (failures - 5))
  secLog('auth.failed', { failures })
  return 'denied'
}

/** Kräver Touch ID igen före en känslig åtgärd, om låset är på (godkänt den senaste minuten räcker). */
export async function reauth(id: string, reason: string) {
  if (Date.now() - lastAuthAt < RECENT_MS) return
  const r = await verify(id, reason)
  if (r !== 'ok') throw new Denied(r === 'unavailable' ? 'Touch ID är inte tillgängligt just nu.' : 'Åtgärden kräver Touch ID.')
}

export function lock(reason: string) {
  if (locked) return
  locked = true
  lockedAt = Date.now()
  secLog('auth.locked', { reason })
  const wc = owner()
  if (wc && !wc.isDestroyed()) wc.send('auth:locked', reason)
}

export function unlocked() {
  locked = false
}

/** Startläget när en användare öppnas. */
export function startSession(id: string) {
  const sec = security(getEntry(id) ?? { id, name: '', color: '', createdAt: '' })
  locked = sec.requireAuth
  lockedAt = Date.now()
}

export function endSession() {
  locked = false
}

// --- Vakter för IPC ---------------------------------------------------------------------------

export const needsProfile = () => {
  if (!activeProfile()) throw new Denied('Ingen användare är vald.')
}
export const needsUnlocked = () => {
  needsProfile()
  if (locked) throw new Denied('Saldo är låst.')
}
/** Sparande tillåts en kort stund efter låsning så att sista ändringarna hinner skrivas. */
export const needsUnlockedOrGrace = () => {
  needsProfile()
  if (locked && Date.now() - lockedAt > GRACE_MS) throw new Denied('Saldo är låst.')
}
export const needsPrivate = () => {
  needsUnlocked()
  const e = getEntry(activeProfile()!)
  if (e && security(e).privateLocked) throw new Denied('De privata delarna är låsta.')
}

// --- Policy från användarens inställningar ------------------------------------------------------

const LOCK_AFTER: Record<string, number> = { '5 minuter': 5, '15 minuter': 15, '1 timme': 60 }
let relaxing = false

/**
 * Uppdaterar säkerhetsinställningarna utifrån det gränssnittet sparar. Att slå på låset eller korta
 * tiden gäller direkt. Att stänga av låset eller förlänga tiden kräver Touch ID; nekas det behålls
 * den strängare inställningen och gränssnittet får veta det.
 */
export function applyPolicy(id: string, saved: { touchId?: unknown; lockAfter?: unknown; onboarded: boolean }) {
  const entry = getEntry(id)
  if (!entry) return
  const cur = security(entry)
  const want: Pick<ProfileSecurity, 'requireAuth' | 'lockAfterMin'> = {
    requireAuth: saved.onboarded && saved.touchId === true,
    lockAfterMin: LOCK_AFTER[String(saved.lockAfter)] ?? 5
  }
  const tighter = (want.requireAuth && !cur.requireAuth) || (want.requireAuth && want.lockAfterMin < cur.lockAfterMin)
  const looser = (!want.requireAuth && cur.requireAuth) || (cur.requireAuth && want.lockAfterMin > cur.lockAfterMin)
  if (tighter && !looser) {
    updateEntry(id, (p) => (p.security = { ...security(p), ...want }))
    return
  }
  if (!looser || relaxing) return
  relaxing = true
  void verify(id, 'ändra låsinställningarna', { strict: false })
    .then((r) => {
      if (r === 'ok') updateEntry(id, (p) => (p.security = { ...security(p), ...want }))
      else {
        secLog('auth.policy-kept', { result: r })
        const wc = owner()
        if (wc && !wc.isDestroyed()) wc.send('auth:policy-kept', { requireAuth: cur.requireAuth, lockAfterMin: cur.lockAfterMin })
      }
    })
    .finally(() => (relaxing = false))
}

/** Låser efter inaktivitet, skärmlås och viloläge. */
export function startIdleWatch() {
  const shouldLock = () => {
    const id = activeProfile()
    if (!id || locked) return null
    const e = getEntry(id)
    return e && security(e).requireAuth ? security(e) : null
  }
  setInterval(() => {
    const sec = shouldLock()
    if (sec && powerMonitor.getSystemIdleTime() >= sec.lockAfterMin * 60) lock('idle')
  }, 15_000).unref()
  for (const ev of ['lock-screen', 'suspend'] as const)
    powerMonitor.on(ev as 'lock-screen', () => {
      if (shouldLock()) lock(ev)
    })
}
