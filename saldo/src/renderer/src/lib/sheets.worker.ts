/// <reference lib="webworker" />
import { sheetsFromData } from './sheets'

// Körs i en egen Worker per fil (se sheets.ts). Resultatet kopieras ut med structured clone
// (bara egna data, inga prototyper eller funktioner). Gränssnittet avslutar workern efter svaret.
self.onmessage = (e: MessageEvent<ArrayBuffer>) => {
  const post = (m: unknown) => (self as unknown as Worker).postMessage(m)
  try {
    post({ ok: true, sheets: sheetsFromData(e.data) })
  } catch (err) {
    post({ ok: false, error: String((err as Error)?.message ?? 'Filen kunde inte läsas.').slice(0, 200) })
  }
}
