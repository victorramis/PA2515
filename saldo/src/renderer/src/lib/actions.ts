import { merchantId, merchantKey, ruleMatches } from './categorize'
import { isoDate } from './format'
import type { AppData, Rule, Transaction } from './types'
import { uid } from './utils'

/** Manuell kategori på valda transaktioner (”Bara denna”, massmarkering). */
export function setManual(d: AppData, ids: string[], categoryId: string) {
  const set = new Set(ids)
  d.transactions.forEach((t) => {
    if (!set.has(t.id)) return
    t.categoryId = categoryId
    t.source = 'manual'
    t.ruleId = undefined
    t.aiConfidence = undefined
    t.skipped = false
  })
}

export function similarRule(tx: Transaction, categoryId: string): Rule {
  const id = merchantId(tx.description)
  const base = { id: uid('r'), categoryId, accountId: null, createdAt: isoDate(new Date()) }
  return id ? { ...base, kind: 'merchant', value: id, label: merchantKey(tx.description) } : { ...base, kind: 'startsWith', value: merchantKey(tx.description) }
}

/** Kan få kategorin automatiskt: saknar kategori, eller har bara en AI-gissning. Manuella, regel- och inlärda val rörs inte. */
export const isOpen = (t: Transaction) => !t.categoryId || t.source === 'ai' || !!t.skipped

/** Liknande transaktioner (samma handlare): alla, och de som saknar säker kategori. */
export function countSimilar(d: AppData, tx: Transaction): { total: number; open: number } {
  const id = merchantId(tx.description)
  if (!id) return { total: 0, open: 0 }
  const sim = d.transactions.filter((t) => t.id !== tx.id && merchantId(t.description) === id)
  return { total: sim.length, open: sim.filter(isOpen).length }
}

/**
 * Sprider en kategori direkt: okategoriserade och AI-gissade transaktioner från samma handlare
 * får samma kategori (inlärd), och handlaren sparas så att framtida transaktioner också får den.
 */
export function propagate(d: AppData, tx: Pick<Transaction, 'id' | 'description'>, categoryId: string, remember = true): number {
  const id = merchantId(tx.description)
  if (!id) return 0
  if (remember) d.learned[id] = categoryId
  let n = 0
  d.transactions.forEach((t) => {
    if (t.id === tx.id || !isOpen(t) || merchantId(t.description) !== id) return
    t.categoryId = categoryId
    t.source = 'learned'
    t.ruleId = undefined
    t.aiConfidence = undefined
    t.suggestions = undefined
    t.skipped = false
    n++
  })
  return n
}

/** ”Alla liknande, även framtida”: skapar regel och kör den på historiken. Manuella val ligger kvar. */
export function applySimilar(d: AppData, tx: Transaction, categoryId: string): { rule: Rule; changed: number } {
  const rule = similarRule(tx, categoryId)
  d.rules.unshift(rule)
  let changed = 0
  d.transactions.forEach((t) => {
    if (!ruleMatches(rule, t)) return
    if (t.source === 'manual' && t.id !== tx.id) return
    t.categoryId = categoryId
    t.source = 'rule'
    t.ruleId = rule.id
    t.aiConfidence = undefined
    t.skipped = false
    changed++
  })
  return { rule, changed }
}

/** ”Kom ihåg”: samma som propagate (finns kvar för äldre anrop). */
export function learn(d: AppData, tx: Transaction, categoryId: string): number {
  return propagate(d, tx, categoryId, true)
}

/** Kör en regel på befintliga transaktioner som inte satts manuellt. */
export function runRule(d: AppData, rule: Rule): number {
  let n = 0
  d.transactions.forEach((t) => {
    if (t.source === 'manual' || !ruleMatches(rule, t)) return
    t.categoryId = rule.categoryId
    t.source = 'rule'
    t.ruleId = rule.id
    t.aiConfidence = undefined
    n++
  })
  return n
}

export function toCsv(rows: string[][]): string {
  return rows.map((r) => r.map((c) => (/[";\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(';')).join('\n')
}

export async function saveText(name: string, content: string): Promise<string | null> {
  if (window.saldo) return window.saldo.saveFile(name, content)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }))
  a.download = name
  a.click()
  return name
}

/**
 * Kategorier från dina tidigare val, per handlare: senaste manuella valet, annars inlärningen.
 * Används för att ta igen okategoriserade som lästes in innan valet gjordes.
 */
export function earlierChoices(d: AppData): Map<string, string> {
  const map = new Map<string, string>()
  Object.entries(d.learned).forEach(([k, v]) => map.set(k, v))
  ;[...d.transactions]
    .filter((t) => t.source === 'manual' && t.categoryId)
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .forEach((t) => {
      const id = merchantId(t.description)
      if (id) map.set(id, t.categoryId!)
    })
  return map
}

/** Transaktioner som kan få kategori från tidigare val. */
export function catchUpCandidates(d: AppData): { id: string; categoryId: string }[] {
  const map = earlierChoices(d)
  const out: { id: string; categoryId: string }[] = []
  d.transactions.forEach((t) => {
    if (!isOpen(t)) return
    const c = map.get(merchantId(t.description))
    if (c && c !== t.categoryId && d.categories.some((k) => k.id === c)) out.push({ id: t.id, categoryId: c })
  })
  return out
}

export function catchUp(d: AppData): number {
  const list = catchUpCandidates(d)
  const by = new Map(list.map((x) => [x.id, x.categoryId]))
  d.transactions.forEach((t) => {
    const c = by.get(t.id)
    if (!c) return
    t.categoryId = c
    t.source = 'learned'
    t.aiConfidence = undefined
    t.suggestions = undefined
    t.skipped = false
  })
  return list.length
}

/**
 * Tar bort transaktioner. Importposter uppdateras (tomma importer försvinner) och
 * borttagna banktransaktioner kommer inte tillbaka vid nästa synk.
 */
export function removeTransactions(d: AppData, ids: string[]): number {
  const gone = new Set(ids)
  const removed = d.transactions.filter((t) => gone.has(t.id))
  if (!removed.length) return 0
  d.transactions = d.transactions.filter((t) => !gone.has(t.id))
  if (d.household) for (const id of gone) delete d.household.links[id]
  const ext = removed.map((t) => t.extId).filter((x): x is string => !!x)
  if (ext.length) d.removedExt = [...new Set([...(d.removedExt ?? []), ...ext])]
  d.imports = d.imports
    .map((i) => ({ ...i, txIds: i.txIds.filter((id) => !gone.has(id)) }))
    .filter((i) => i.txIds.length > 0)
  return removed.length
}

/** Det som försvinner med ett konto (för bekräftelsen). */
export function accountFootprint(d: AppData, accountId: string) {
  return {
    transactions: d.transactions.filter((t) => t.accountId === accountId).length,
    imports: d.imports.filter((i) => i.accountId === accountId).length,
    rules: d.rules.filter((r) => r.accountId === accountId).length,
    profiles: d.profiles.filter((p) => p.accountId === accountId).length
  }
}

/**
 * Tar bort ett konto med dess transaktioner, importer, kontobundna regler och importprofiler.
 * Returnerar bankkopplingens session om inget annat konto använder den (så att den kan avslutas).
 */
export function removeAccount(d: AppData, accountId: string): { sessionId: string | null } {
  const acct = d.accounts.find((a) => a.id === accountId)
  if (!acct) return { sessionId: null }
  d.accounts = d.accounts.filter((a) => a.id !== accountId)
  d.transactions = d.transactions.filter((t) => t.accountId !== accountId)
  d.imports = d.imports.filter((i) => i.accountId !== accountId)
  d.rules = d.rules.filter((r) => r.accountId !== accountId)
  d.profiles = d.profiles.filter((p) => p.accountId !== accountId)
  const sid = acct.eb?.sessionId ?? null
  return { sessionId: sid && !d.accounts.some((a) => a.eb?.sessionId === sid) ? sid : null }
}
