import { Fragment, type ReactNode } from 'react'

/**
 * Enkel Markdown för Claudes svar: rubriker, stycken, punkt- och numrerade listor, tabeller, fet och kursiv
 * text, kod och länkar. Byggs som React-element (ingen HTML från svaret), så inget kan köras.
 */
export function Markdown({ text }: { text: string }) {
  return <div className="md">{blocks(text)}</div>
}

function blocks(text: string): ReactNode[] {
  const lines = text.replace(/\r/g, '').split('\n')
  const out: ReactNode[] = []
  let i = 0
  while (i < lines.length) {
    const l = lines[i]
    if (!l.trim()) {
      i++
      continue
    }
    if (/^```/.test(l)) {
      const code: string[] = []
      i++
      while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++])
      i++
      out.push(<pre key={out.length}><code>{code.join('\n')}</code></pre>)
      continue
    }
    const h = l.match(/^(#{1,4})\s+(.*)$/)
    if (h) {
      const lvl = h[1].length
      out.push(lvl <= 2 ? <h3 key={out.length}>{inline(h[2])}</h3> : <h4 key={out.length}>{inline(h[2])}</h4>)
      i++
      continue
    }
    if (/^\s*([-*_])\1\1+\s*$/.test(l)) {
      out.push(<hr key={out.length} />)
      i++
      continue
    }
    if (/^\s*\|/.test(l) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const head = cells(l)
      const align = cells(lines[i + 1]).map((c): 'left' | 'right' | 'center' | undefined => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : c.startsWith(':') ? 'left' : undefined))
      i += 2
      const rows: string[][] = []
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(cells(lines[i++]))
      // Kolumner med belopp högerställs.
      const num = head.map((_, j) => rows.length > 0 && rows.every((r) => !r[j] || /^[−\-+]?[\d\s  .,]+(kr|%|mn|tkr)?\**$/.test(r[j].replace(/\*\*/g, '').trim())))
      out.push(
        <div key={out.length} className="md-table">
          <table>
            <thead>
              <tr>{head.map((c, j) => <th key={j} style={{ textAlign: align[j] ?? (num[j] ? 'right' : 'left') }}>{inline(c)}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r, k) => (
                <tr key={k}>{head.map((_, j) => <td key={j} className={num[j] ? 'num' : undefined} style={{ textAlign: align[j] ?? (num[j] ? 'right' : 'left') }}>{inline(r[j] ?? '')}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )
      continue
    }
    const li = /^\s*([-*•]|\d+[.)])\s+/
    if (li.test(l)) {
      const ordered = /^\s*\d/.test(l)
      const items: ReactNode[] = []
      while (i < lines.length && (li.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
        const m = lines[i]
        if (li.test(m)) items.push(<li key={items.length}>{inline(m.replace(li, ''))}</li>)
        else items[items.length - 1] = <li key={items.length - 1}>{(items[items.length - 1] as { props: { children: ReactNode } }).props.children} {inline(m.trim())}</li>
        i++
      }
      out.push(ordered ? <ol key={out.length}>{items}</ol> : <ul key={out.length}>{items}</ul>)
      continue
    }
    if (/^>\s?/.test(l)) {
      const q: string[] = []
      while (i < lines.length && /^>\s?/.test(lines[i])) q.push(lines[i++].replace(/^>\s?/, ''))
      out.push(<blockquote key={out.length}>{inline(q.join(' '))}</blockquote>)
      continue
    }
    const para: string[] = []
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|\s*\||\s*([-*•]|\d+[.)])\s+|>)/.test(lines[i])) para.push(lines[i++])
    if (!para.length) para.push(lines[i++])
    out.push(<p key={out.length}>{para.map((p, k) => <Fragment key={k}>{k > 0 && <br />}{inline(p)}</Fragment>)}</p>)
  }
  return out
}

function cells(row: string): string[] {
  return row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim())
}

/** Fet, kursiv, kod och länkar på en rad. */
export function inline(s: string): ReactNode[] {
  const out: ReactNode[] = []
  // 1: fet · 2: kod · 3–4: länk · 5: kursiv
  const re = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|\*([^*\s][^*]*)\*/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(s.slice(last, m.index))
    const k = out.length
    if (m[1] !== undefined) out.push(<strong key={k}>{inline(m[1])}</strong>)
    else if (m[2] !== undefined) out.push(<code key={k}>{m[2]}</code>)
    else if (m[3] !== undefined) out.push(<a key={k} href={m[4]} target="_blank" rel="noreferrer">{m[3]}</a>)
    else out.push(<em key={k}>{m[5]}</em>)
    last = m.index + m[0].length
  }
  if (last < s.length) out.push(s.slice(last))
  return out
}
