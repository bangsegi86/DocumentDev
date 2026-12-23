import type { JSONContent } from '@tiptap/core'
import { lcs, pairSimilar } from './align'
import { contentKey, plainText } from './text'

export interface CellChange {
  column: string
  before: string
  after: string
  /** The words are the same; a picture or link target differs. */
  hidden?: boolean
}
export interface RowChange {
  op: 'added' | 'removed' | 'changed'
  /** What the row is about: its field name, or its first filled cell. */
  name: string
  cells: CellChange[]
}
export interface TableChange {
  columnsAdded: string[]
  columnsRemoved: string[]
  columnsRenamed: [string, string][]
  rows: RowChange[]
  /** Rows that exist on both sides are in a different order. */
  reordered: boolean
}

interface Cell {
  text: string
  key: string
  /** Identifies a merged cell across the grid positions it covers. */
  id: number
}
export interface Grid {
  rows: Cell[][]
  /** Index of the row naming the columns, or -1. */
  header: number
  names: string[]
}

/** Lay a table out as a full grid; merged cells appear in every position. */
export function toGrid(table: JSONContent): Grid {
  const rows: Cell[][] = []
  const headerRow: boolean[] = []
  let id = 0
  ;(table.content ?? []).forEach((row, r) => {
    rows[r] ??= []
    headerRow[r] = !!row.content?.length && row.content.every((c) => c.type === 'tableHeader')
    let c = 0
    for (const node of row.content ?? []) {
      while (rows[r][c]) c++
      const cell: Cell = { text: plainText(node), key: contentKey(node), id: id++ }
      const height = Math.min(Number(node.attrs?.rowspan) || 1, (table.content ?? []).length - r)
      const width = Number(node.attrs?.colspan) || 1
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) (rows[r + y] ??= [])[c + x] = cell
      }
      c += width
    }
  })
  const width = Math.max(0, ...rows.map((r) => r.length))
  for (const r of rows) for (let c = 0; c < width; c++) r[c] ??= { text: '', key: '', id: id++ }
  // Column names: the last of the header rows, else a first row that reads
  // like one (every cell filled, no repeats). A title across the top is not it.
  const usable = (r: Cell[]): boolean => r.length > 0 && new Set(r.map((c) => c.text)).size === r.length && r.every((c) => c.text)
  let header = -1
  for (let r = 0; r < Math.min(rows.length - 1, 3); r++) {
    const spread = new Set(rows[r].map((c) => c.id)).size > 1 || width === 1
    if (spread && (headerRow[r] || (header < 0 && usable(rows[r])))) header = r
    else if (header >= 0) break
  }
  const names = Array.from({ length: width }, (_, c) => (header >= 0 && rows[header][c].text) || `#${c + 1}`)
  return { rows, header, names }
}

const bodyOf = (g: Grid): Cell[][] => g.rows.filter((_, r) => r !== g.header)

/** Running numbers (1, 2, 3 …): inserting a row shifts them all, which says
 *  nothing about the rows themselves. */
function isNumbering(g: Grid, c: number): boolean {
  if (/^(번호|순번|no\.?|#|№|seq\.?)$/i.test(g.names[c])) return true
  const v = bodyOf(g).map((r) => r[c].text)
  return v.length > 2 && v.every((x, i) => x === String(i + 1))
}

function matchColumns(a: Grid, b: Grid): { pairs: [number, number][]; renamed: [number, number][] } {
  const named = (g: Grid): string[] => {
    const seen = new Map<string, number>()
    return g.names.map((n) => {
      const k = n.replace(/\s+/g, '').toLowerCase()
      seen.set(k, (seen.get(k) ?? 0) + 1)
      return `${k}/${seen.get(k)}`
    })
  }
  const [an, bn] = [named(a), named(b)]
  const pairs = an.flatMap((k, i) => (bn.includes(k) ? [[i, bn.indexOf(k)] as [number, number]] : []))
  const restA = an.map((_, i) => i).filter((i) => !pairs.some((p) => p[0] === i))
  const restB = bn.map((_, j) => j).filter((j) => !pairs.some((p) => p[1] === j))
  // A renamed column still holds mostly the same values.
  const values = (g: Grid, c: number): string[] => bodyOf(g).map((r) => r[c].text)
  const same = (i: number, j: number): number => {
    const x = values(a, restA[i])
    const y = values(b, restB[j])
    if (!x.some(Boolean) || !y.some(Boolean)) return restA[i] === restB[j] && a.names.length === b.names.length ? 0.6 : 0
    return lcs(x, y).filter(([p]) => x[p]).length / Math.max(1, x.filter(Boolean).length)
  }
  const renamed = pairSimilar(restA.length, restB.length, same, 0.5).map(([i, j]) => [restA[i], restB[j]] as [number, number])
  return { pairs: [...pairs, ...renamed].sort((p, q) => p[1] - q[1]), renamed }
}

/** The column that identifies a row (field name, ID …), as a pair index. */
function keyColumn(a: Cell[][], b: Cell[][], names: string[], pairs: [number, number][], skip: Set<number>): number {
  let best = -1
  let bestScore = 0
  pairs.forEach(([i, j], p) => {
    if (skip.has(p) || !a.length || !b.length) return
    const x = a.map((r) => r[i].text).filter(Boolean)
    const y = b.map((r) => r[j].text).filter(Boolean)
    const unique = Math.min(new Set(x).size / a.length, new Set(y).size / b.length)
    if (unique < 0.7) return
    const inB = new Set(y)
    const shared = x.filter((v) => inB.has(v)).length / Math.max(1, Math.min(x.length, y.length))
    const likely = /필드|항목|컬럼|칼럼|파라미터|field|column|param|(^|\W)id$|코드|code|key|이름|name|(?<!설)명$/i.test(names[j]) ? 0.4 : 0
    const score = unique + shared + likely - p * 0.01
    if (score > bestScore) {
      best = p
      bestScore = score
    }
  })
  return best
}

/** Compare two tables; null when their content is the same. */
export function diffTables(before: JSONContent, after: JSONContent): TableChange | null {
  const a = toGrid(before)
  const b = toGrid(after)
  const { pairs, renamed } = matchColumns(a, b)
  const used = (side: 0 | 1, c: number): boolean => pairs.some((p) => p[side] === c)
  const numbering = new Set(pairs.flatMap(([i, j], p) => (isNumbering(a, i) && isNumbering(b, j) ? [p] : [])))
  const out: TableChange = {
    columnsAdded: b.names.filter((_, c) => !used(1, c)),
    columnsRemoved: a.names.filter((_, c) => !used(0, c)),
    columnsRenamed: renamed.map(([i, j]) => [a.names[i], b.names[j]]),
    rows: [],
    reordered: false
  }
  const ra = bodyOf(a)
  const rb = bodyOf(b)
  const compared = pairs.filter((_, p) => !numbering.has(p))
  const sig = (row: Cell[], side: 0 | 1): string => compared.map((p) => row[p[side]].key).join('\u0001')
  const [sa, sb] = [ra.map((r) => sig(r, 0)), rb.map((r) => sig(r, 1))]

  // Which old row is each new row?
  const match = new Map<number, number>()
  const key = keyColumn(ra, rb, b.names, pairs, numbering)
  if (key >= 0) {
    const [i, j] = pairs[key]
    const waiting = new Map<string, number[]>()
    ra.forEach((r, x) => r[i].text && waiting.set(r[i].text, [...(waiting.get(r[i].text) ?? []), x]))
    // Rows sharing a name: identical ones first, then in order.
    const take = (y: number, exact: boolean): void => {
      const list = waiting.get(rb[y][j].text)
      const at = list?.findIndex((x) => !exact || sa[x] === sb[y]) ?? -1
      if (at >= 0 && !match.has(y)) match.set(y, list!.splice(at, 1)[0])
    }
    rb.forEach((_, y) => take(y, true))
    rb.forEach((_, y) => take(y, false))
  } else {
    for (const [x, y] of lcs(sa, sb)) match.set(y, x)
  }
  // The rest: a row whose name (or, without names, some content) was edited.
  const taken = new Set(match.values())
  const restA = ra.map((_, x) => x).filter((x) => !taken.has(x))
  const restB = rb.map((_, y) => y).filter((y) => !match.has(y))
  const alike = (p: number, q: number): number => {
    let same = 0
    let filled = 0
    for (const [i, j] of compared) {
      const [x, y] = [ra[restA[p]][i].text, rb[restB[q]][j].text]
      if (!x && !y) continue
      filled++
      if (x === y) same++
    }
    return same >= 2 || compared.length <= 2 ? same / Math.max(1, filled) : 0
  }
  for (const [p, q] of pairSimilar(restA.length, restB.length, alike, key >= 0 ? 0.6 : 0.5)) match.set(restB[q], restA[p])

  const nameOf = (row: Cell[], side: 0 | 1): string => {
    const own = key >= 0 ? row[pairs[key][side]].text : ''
    return own || compared.map((p) => row[p[side]].text).find(Boolean) || row.map((c) => c.text).find(Boolean) || ''
  }
  const filled = (row: Cell[], g: Grid, side: 0 | 1): CellChange[] => {
    const seen = new Set<number>()
    return row.flatMap((c, i) => {
      if (!c.text || seen.has(c.id) || isNumbering(g, i)) return []
      seen.add(c.id)
      return [{ column: g.names[i], before: side ? '' : c.text, after: side ? c.text : '' }]
    })
  }
  const matched = new Set(match.values())
  const removed = ra.map((_, x) => x).filter((x) => !matched.has(x) && ra[x].some((c) => c.key))
  const dropRemoved = (before: number): void => {
    while (removed.length && removed[0] < before) {
      const row = ra[removed.shift()!]
      out.rows.push({ op: 'removed', name: nameOf(row, 0), cells: filled(row, a, 0) })
    }
  }
  const reported = new Set<string>()
  let last = -1
  rb.forEach((row, y) => {
    const x = match.get(y)
    if (x === undefined) {
      if (row.some((c) => c.key)) out.rows.push({ op: 'added', name: nameOf(row, 1), cells: filled(row, b, 1) })
      return
    }
    if (x < last) out.reordered = true
    last = Math.max(last, x)
    dropRemoved(x)
    const cells = compared.flatMap(([i, j]) => {
      const [p, q] = [ra[x][i], row[j]]
      if (p.key === q.key) return []
      // A merged cell changes once, not once per row it covers.
      const once = `${p.id}/${q.id}`
      if (reported.has(once)) return []
      reported.add(once)
      return [{ column: b.names[j], before: p.text, after: q.text, ...(p.text === q.text ? { hidden: true } : {}) }]
    })
    if (cells.length) out.rows.push({ op: 'changed', name: nameOf(ra[x], 0) || nameOf(row, 1), cells })
  })
  dropRemoved(Infinity)
  const any = out.rows.length || out.columnsAdded.length || out.columnsRemoved.length || out.columnsRenamed.length || out.reordered
  return any ? out : null
}

/** How likely two tables are versions of the same one, 0–1. */
export function tableSimilarity(before: JSONContent, after: JSONContent): number {
  const [a, b] = [toGrid(before), toGrid(after)]
  const share = (x: string[], y: string[]): number => {
    const inY = new Set(y)
    return x.length || y.length ? (2 * x.filter((v) => inY.has(v)).length) / (x.length + y.length) : 0
  }
  const cells = (g: Grid): string[] => [...new Set(bodyOf(g).flatMap((r) => r.map((c) => c.text)).filter(Boolean))]
  return 0.5 * share(a.names, b.names) + 0.5 * share(cells(a), cells(b))
}

