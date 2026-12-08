import { useEffect, useRef, useState } from 'react'
import { Dialog } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Button } from '@/components/ui/primitives'
import { toastError, toastOk, toastUndo } from '@/components/ui/toast'
import { formatNumber } from '@/lib/format'
import type { Attachment, Transaction } from '@/lib/types'
import { useStore } from '@/store'

const size = (b: number) => (b >= 1024 * 1024 ? `${formatNumber(b / 1024 / 1024, 1)} MB` : `${Math.max(1, Math.round(b / 1024))} kB`)
const errMsg = (e: unknown, fallback: string) => {
  const m = e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : ''
  return m && !/Nekad|Ogiltiga/.test(m) ? m : fallback
}

/** Kvitton och andra filer till en transaktion. Filerna krypteras och lagras av Mac-appen. */
export function Attachments({ tx }: { tx: Transaction }) {
  const update = useStore((s) => s.update)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState<Attachment | null>(null)
  const list = tx.attachments ?? []

  if (!window.saldo) {
    return list.length ? <div className="text-label text-text3">{list.length} bilagor (visas i appen)</div> : null
  }

  const add = async () => {
    setBusy(true)
    try {
      const a = await window.saldo!.attachments.add()
      if (!a) return
      update((x) => {
        const t = x.transactions.find((y) => y.id === tx.id)
        if (t) t.attachments = [...(t.attachments ?? []), a]
      }, 'Bifoga fil')
      toastOk(`${a.name} bifogad`)
    } catch (e) {
      toastError(errMsg(e, 'Filen kunde inte bifogas.'))
    } finally {
      setBusy(false)
    }
  }

  const remove = (a: Attachment) => {
    update((x) => {
      const t = x.transactions.find((y) => y.id === tx.id)
      if (t) t.attachments = (t.attachments ?? []).filter((y) => y.id !== a.id)
      if (t && !t.attachments?.length) delete t.attachments
    }, `Ta bort ${a.name}`)
    toastUndo(`${a.name} borttagen. Filen raderas från datorn nästa gång du öppnar Saldo.`)
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center text-label text-text2">
        <span className="flex-1">Bilagor</span>
        <button type="button" disabled={busy} onClick={add} className="flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-label text-accent disabled:opacity-50">
          <Icon name="clip" size={13} /> {busy ? 'Bifogar…' : 'Bifoga kvitto'}
        </button>
      </div>
      {list.length === 0 && <div className="text-label text-text3">PDF eller bild, högst 15 MB. Lagras krypterat.</div>}
      {list.map((a) => (
        <div key={a.id} className="group flex items-center gap-2 rounded-md border border-line px-2 py-1.5 text-[12.5px]">
          <Icon name={a.mime === 'application/pdf' ? 'file' : 'clip'} size={14} />
          <button type="button" className="min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-left text-text hover:underline" onClick={() => setOpen(a)} title={`Visa ${a.name}`}>
            {a.name}
          </button>
          <span className="num text-[11px] text-text3">{size(a.size)}</span>
          <button type="button" aria-label={`Ta bort ${a.name}`} title="Ta bort" className="cursor-pointer border-0 bg-transparent p-0 text-text3 hover:text-neg" onClick={() => remove(a)}>
            <Icon name="trash" size={13} />
          </button>
        </div>
      ))}
      {open && <Preview a={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

function Preview({ a, onClose }: { a: Attachment; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [pages, setPages] = useState(0)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let alive = true
    window.saldo!.attachments
      .read(a.id)
      .then(async (r) => {
        if (!alive) return
        if (r.mime === 'application/pdf') {
          // PDF ritas med pdf.js på canvas (inga inbäddade visare, inga skript ur filen).
          const pdfjs = await import('pdfjs-dist')
          const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
          pdfjs.GlobalWorkerOptions.workerSrc = worker
          const doc = await pdfjs.getDocument({ data: new Uint8Array(r.data), isEvalSupported: false }).promise
          const n = Math.min(doc.numPages, 10)
          if (!alive || !box.current) return
          box.current.replaceChildren()
          for (let i = 1; i <= n; i++) {
            const page = await doc.getPage(i)
            const vp = page.getViewport({ scale: 1.4 })
            const canvas = document.createElement('canvas')
            canvas.width = vp.width
            canvas.height = vp.height
            canvas.style.width = '100%'
            canvas.className = 'mb-2 rounded border border-line bg-white'
            box.current?.appendChild(canvas)
            await page.render({ canvasContext: canvas.getContext('2d')!, viewport: vp, canvas }).promise
          }
          setPages(doc.numPages)
        } else {
          // data:-adress (sidans CSP tillåter inte blob: för bilder).
          const bytes = new Uint8Array(r.data)
          let bin = ''
          for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
          setUrl(`data:${r.mime};base64,${btoa(bin)}`)
        }
      })
      .catch((e) => alive && setErr(errMsg(e, 'Bilagan kunde inte visas.')))
    return () => {
      alive = false
    }
  }, [a.id])

  const save = async () => {
    try {
      const p = await window.saldo!.attachments.save(a.id, a.name)
      if (p) toastOk('Kopian är sparad. Den är inte krypterad.')
    } catch (e) {
      toastError(errMsg(e, 'Kopian kunde inte sparas.'))
    }
  }

  return (
    <Dialog open onClose={onClose} title={a.name} width={720}>
      <div className="mt-3 max-h-[70vh] overflow-auto rounded-lg bg-surface2 p-3">
        {err && <div className="py-10 text-center text-text2">{err}</div>}
        {url && <img src={url} alt={a.name} className="mx-auto block max-w-full rounded" />}
        <div ref={box} />
        {!err && !url && !pages && <div className="py-10 text-center text-text2">Öppnar…</div>}
      </div>
      <div className="mt-3 flex items-center gap-2">
        <span className="flex-1 text-label text-text3">
          {size(a.size)} · bifogad {a.addedAt}
          {pages > 10 ? ` · visar 10 av ${pages} sidor` : ''}
        </span>
        <Button onClick={save}>Spara kopia…</Button>
        <Button variant="primary" onClick={onClose}>
          Stäng
        </Button>
      </div>
    </Dialog>
  )
}
