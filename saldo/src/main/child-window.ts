import type { BrowserWindow } from 'electron'

/**
 * Inloggningsfönster (minPension, banken) öppnas ovanpå Saldo som barnfönster.
 *
 * macOS: om huvudfönstret är i helskärm och ett barnfönster stängs kan macOS ta med sig
 * huvudfönstret (helskärmsytan stängs och Saldo försvinner). Därför:
 * - barnfönstret kan inte självt gå i helskärm (det blir ett hjälpfönster på samma helskärmsyta),
 * - det kopplas loss från huvudfönstret precis innan det stängs, oavsett om Saldo eller användaren stänger det,
 * - huvudfönstret får fokus igen efteråt.
 */
export const CHILD_WINDOW_OPTIONS = { fullscreenable: false } as const

export function detachOnClose(child: BrowserWindow, getMain: () => BrowserWindow | null) {
  child.on('close', () => {
    if (process.platform !== 'darwin' || child.isDestroyed()) return
    try {
      if (child.getParentWindow()) child.setParentWindow(null)
    } catch {
      /* fönstret håller redan på att försvinna */
    }
  })
  child.on('closed', () => {
    const main = getMain()
    if (!main || main.isDestroyed()) return
    if (main.isMinimized()) main.restore()
    if (!main.isVisible()) main.show()
    main.focus()
  })
}
