import { toast as sonner } from 'sonner'
import { useStore } from '@/store'

/** Bekräftelse med ”Ångra” i 8 s (samma som ⌘Z). */
export function toastUndo(message: string) {
  sonner(message, {
    duration: 8000,
    action: {
      label: 'Ångra',
      onClick: () => {
        useStore.getState().undo()
      }
    }
  })
}

export function toastOk(message: string) {
  sonner(message, { duration: 4000 })
}

export function toastError(message: string) {
  sonner.error(message, { duration: 6000 })
}

/** Resultat av en riktig banksynk. null = inga riktiga kopplingar (exempeldata). */
export function reportSync(s: { accounts: number; added: number; errors: string[] } | null) {
  if (!s) return
  if (s.errors.length) toastError(s.errors.join(' · '))
  else toastOk(s.added ? `${s.added} nya transaktioner hämtade från banken` : 'Synkat · inga nya transaktioner')
}
