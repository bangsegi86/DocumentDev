import type { JSONContent } from '@tiptap/core'
import { gaps, lcs, pairSimilar, similarity } from './align'
import { diffTables, tableSimilarity, toGrid, type TableChange } from './diffTables'
import { contentKey, plainText } from './text'

export type BlockKind = 'heading' | 'text' | 'code' | 'image' | 'divider' | 'table'

export interface BlockChange {
  op: 'added' | 'removed' | 'changed' | 'moved'
  kind: BlockKind
  before: string
  after: string
  /** Same words, but something else changed. */
  note?: 'level' | 'link' | 'image' | 'form'
  /** A changed table. */
  table?: TableChange
  /** Size of an added / removed / moved table. */
  size?: { rows: number; columns: string[] }
}
export interface SectionChange {
  /** Headings leading to this place, outermost first. */
  trail: string[]
  changes: BlockChange[]
}

interface Block {
  kind: BlockKind
  /** Heading level, list or quote: a change of form, not of words. */
  form: string
  key: string
  text: string
  node: JSONContent
  trail: string[]
}

/** The document as a flat list of comparable blocks. */
function flatten(doc: JSONContent): Block[] {
  const out: Block[] = []
  const heads: { level: number; text: string }[] = []
  const visit = (node: JSONContent, form: string): void => {
    switch (node.type) {
      case 'bulletList':
      case 'orderedList':
        node.content?.forEach((item) => item.content?.forEach((c) => visit(c, `${form}${node.type === 'bulletList' ? '•' : '1'}`)))
        return
      case 'blockquote':
        node.content?.forEach((c) => visit(c, `${form}>`))
        return
    }
    const text = plainText(node)
    const key = contentKey(node)
    if (node.type === 'heading') {
      const level = Number(node.attrs?.level) || 1
      while (heads.length && heads[heads.length - 1].level >= level) heads.pop()
      if (text) heads.push({ level, text })
      form += `h${level}`
    }
    const kind: BlockKind =
      node.type === 'heading' ? 'heading'
      : node.type === 'table' ? 'table'
      : node.type === 'codeBlock' ? 'code'
      : node.type === 'horizontalRule' ? 'divider'
      : node.type === 'image' || (!text && key) ? 'image'
      : 'text'
    // Blank lines are spacing, not content.
    if (kind === 'text' && !key) return
    if (kind === 'heading' && !text) return
    const grid = kind === 'table' ? toGrid(node).rows.map((r) => r.map((c) => c.key).join('\u0001')).join('\u0004') : key
    out.push({ kind, form, key: grid, text, node, trail: heads.map((h) => h.text) })
  }
  doc.content?.forEach((n) => visit(n, ''))
  return out
}

function score(a: Block, b: Block): number {
  if (a.kind !== b.kind) return a.key === b.key && a.kind !== 'table' && b.kind !== 'table' ? 1 : 0
  if (a.kind === 'table') return tableSimilarity(a.node, b.node)
  if (a.kind === 'image' || a.kind === 'divider') return 0.5
  return similarity(a.text, b.text)
}

/** Everything that differs in content between two states of a document, by
 *  section. Styling (colours, bold, widths) is not compared. */
export function diffDocs(before: JSONContent, after: JSONContent): SectionChange[] {
  const a = flatten(before)
  const b = flatten(after)
  const sig = (x: Block): string => `${x.kind}\u0005${x.form}\u0005${x.key}`
  const found: { at: number; trail: string[]; change: BlockChange }[] = []
  const goneA: { i: number; at: number }[] = []
  const newB: number[] = []

  const exact = lcs(a.map(sig), b.map(sig))
  for (const [i0, i1, j0, j1] of gaps(exact, a.length, b.length)) {
    // One heading where another was, with everything around it unchanged: it
    // was reworded, however different the words.
    const reworded = i1 - i0 === 1 && j1 - j0 === 1 && a[i0].kind === 'heading' && a[i0].form === b[j0].form
    const pairs = pairSimilar(i1 - i0, j1 - j0, (i, j) => (reworded ? 1 : score(a[i0 + i], b[j0 + j])), 0.35).map(([i, j]) => [i0 + i, j0 + j])
    const pairedB = new Set(pairs.map((p) => p[1]))
    let next = j0
    const pairOf = new Map(pairs.map(([i, j]) => [i, j]))
    for (let i = i0; i < i1; i++) {
      const j = pairOf.get(i)
      if (j === undefined) goneA.push({ i, at: next })
      else {
        next = j + 1
        const change = changed(a[i], b[j])
        if (change) found.push({ at: j, trail: b[j].trail, change })
      }
    }
    for (let j = j0; j < j1; j++) if (!pairedB.has(j)) newB.push(j)
  }

  // The same block gone in one place and new in another was moved.
  const gone = new Map<string, number[]>()
  goneA.forEach((g, n) => gone.set(sig(a[g.i]), [...(gone.get(sig(a[g.i])) ?? []), n]))
  const moved = new Set<number>()
  for (const j of newB) {
    const from = b[j].kind === 'divider' ? undefined : gone.get(sig(b[j]))?.shift()
    if (from !== undefined) moved.add(from)
    found.push({ at: j, trail: b[j].trail, change: whole(from === undefined ? 'added' : 'moved', b[j]) })
  }
  goneA.forEach((g, n) => {
    // Just before what follows it now.
    if (!moved.has(n)) found.push({ at: g.at - 0.5, trail: a[g.i].trail, change: whole('removed', a[g.i]) })
  })

  const out: SectionChange[] = []
  for (const { trail, change } of found.sort((x, y) => x.at - y.at)) {
    const last = out[out.length - 1]
    if (last && last.trail.join('\u0001') === trail.join('\u0001')) last.changes.push(change)
    else out.push({ trail, changes: [change] })
  }
  return out
}

function whole(op: 'added' | 'removed' | 'moved', x: Block): BlockChange {
  const change: BlockChange = {
    op,
    kind: x.kind,
    before: op === 'added' ? '' : x.text,
    after: op === 'removed' ? '' : x.text
  }
  if (x.kind === 'table') {
    const g = toGrid(x.node)
    change.size = { rows: g.rows.length - (g.header >= 0 ? 1 : 0), columns: g.header >= 0 ? g.names : [] }
  }
  return change
}

function changed(a: Block, b: Block): BlockChange | null {
  const change: BlockChange = { op: 'changed', kind: b.kind, before: a.text, after: b.text }
  if (b.kind === 'table') {
    const table = diffTables(a.node, b.node)
    return table && { ...change, before: '', after: '', table }
  }
  if (a.text === b.text) {
    const pictures = (k: string): string => (k.match(/\u0003[^\u0003]*\u0003/g) ?? []).join()
    change.note =
      a.key === b.key ? (b.kind === 'heading' && a.kind === 'heading' ? 'level' : 'form')
      : pictures(a.key) !== pictures(b.key) ? 'image'
      : 'link'
  }
  return change
}
