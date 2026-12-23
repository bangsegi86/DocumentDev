import type { JSONContent } from '@tiptap/core'
import type { Editor } from '@tiptap/react'
import type { Node as PMNode } from '@tiptap/pm/model'
import { closeHistory } from '@tiptap/pm/history'
import { toGrid } from '../diff/diffTables'

// The document's own "revision history" table: found by its column names, and
// extended in the style of the rows already there.

const COLUMN = {
  number: /^(번호|순번|no\.?|#|№)$/i,
  date: /일자|날짜|일시|(개정|변경|수정|작성)일|date/i,
  version: /버전|version|차수|^rev\.?$|^ver\.?$/i,
  content: /내역|내용|사유|설명|change|description|summary/i,
  author: /작성자|수정자|변경자|개정자|담당|author|editor/i
}
type Role = keyof typeof COLUMN

function roles(names: string[]): Partial<Record<Role, number>> {
  const out: Partial<Record<Role, number>> = {}
  names.forEach((name, i) => {
    const role = (Object.keys(COLUMN) as Role[]).find((r) => out[r] === undefined && COLUMN[r].test(name.trim()))
    if (role) out[role] = i
  })
  return out
}

export function isRevisionTable(table: JSONContent): boolean {
  if (table.type !== 'table') return false
  const grid = toGrid(table)
  const r = roles(grid.names)
  return grid.header >= 0 && r.version !== undefined && r.content !== undefined && r.date !== undefined
}

/** The document without its revision table, whose rows describe the changes
 *  rather than being one. */
export function withoutRevisionTable(doc: JSONContent): JSONContent {
  const at = doc.content?.findIndex(isRevisionTable) ?? -1
  return at < 0 ? doc : { ...doc, content: doc.content!.filter((_, i) => i !== at) }
}

const bare = (version: string): string => version.trim().replace(/^v(er)?\.?\s*(?=\d)/i, '').toLowerCase()

interface Found {
  pos: number
  table: PMNode
  header: number
  role: Partial<Record<Role, number>>
}

/** The table, if its rows are plain enough to add one like them. */
function find(doc: PMNode): Found | null {
  let found: Found | null = null
  doc.forEach((table, pos) => {
    if (found || table.type.name !== 'table') return
    const json = table.toJSON() as JSONContent
    if (!isRevisionTable(json)) return
    const { header, names } = toGrid(json)
    let plain = true
    table.forEach((row) => {
      if (row.childCount !== names.length) plain = false
      row.forEach((c) => {
        if (c.attrs.colspan !== 1 || c.attrs.rowspan !== 1) plain = false
      })
    })
    if (plain) found = { pos, table, header, role: roles(names) }
  })
  return found
}

const cellText = (row: PMNode, i: number | undefined): string => (i === undefined ? '' : row.child(i).textContent.trim())

function hasVersion(f: Found, label: string): boolean {
  let has = false
  f.table.forEach((row, _o, i) => {
    if (i > f.header && bare(cellText(row, f.role.version)) === bare(label)) has = true
  })
  return has
}

/** Can a row be added, and is this version already listed? */
export function revisionTable(doc: PMNode, label: string): { listed: boolean } | null {
  const f = find(doc)
  return f && { listed: hasVersion(f, label) }
}

/** Today in the style of an existing date: 2024.01.02, 24/1/2, 2024. 1. 2. */
export function dateLike(sample: string, now = new Date()): string {
  const m = /^(\d{4}|\d{2})(\D{1,3})(\d{1,2})(\D{1,3})(\d{1,2})(\D{0,2})$/.exec(sample.trim())
  const two = (n: number): string => String(n).padStart(2, '0')
  const [y, mo, d] = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
  if (!m) return /^\d{8}$/.test(sample.trim()) ? `${y}${two(mo)}${two(d)}` : `${y}-${two(mo)}-${two(d)}`
  // Single digits seen without a zero mean this style doesn't pad.
  const pad = m[3].length === 2 && m[5].length === 2 ? two : String
  return `${m[1].length === 2 ? two(y % 100) : y}${m[2]}${pad(mo)}${m[4]}${pad(d)}${m[6]}`
}

/** Add a row for a version. @returns false if there is no suitable table or
 *  the version is already listed. */
export function addRevision(editor: Editor, label: string, content: string): boolean {
  const f = find(editor.state.doc)
  if (!f || hasVersion(f, label)) return false
  const { table, role, header, pos } = f
  const { tableCell, paragraph } = editor.schema.nodes
  const rows: { row: PMNode; pos: number }[] = []
  table.forEach((row, offset, i) => {
    if (i > header) rows.push({ row, pos: pos + 1 + offset })
  })
  const columns = table.child(header).childCount
  const isEmpty = (row: PMNode): boolean =>
    Array.from({ length: columns }, (_, i) => i).every((i) => i === role.number || (!cellText(row, i) && row.child(i).textContent === '' && !row.child(i).firstChild?.isAtom))
  const used = rows.filter((r) => !isEmpty(r.row))
  // Newest first or last? Go by the versions, then the dates.
  const order = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true })
  const [first, last] = [used[0]?.row, used[used.length - 1]?.row]
  const compare = first && last && first !== last
    ? order(bare(cellText(first, role.version)), bare(cellText(last, role.version))) || order(cellText(first, role.date), cellText(last, role.date))
    : 0
  const newestFirst = compare > 0
  const like = newestFirst ? first : last

  const number = Number(cellText(like ?? table.child(header), role.number))
  const values: Partial<Record<Role, string>> = {
    number: number ? String(number + 1) : used.length ? '' : '1',
    date: dateLike(cellText(like ?? table.child(header), role.date)),
    version: like && /^\d/.test(cellText(like, role.version)) ? label.replace(/^v(er)?\.?\s*(?=\d)/i, '') : label,
    content,
    author: like ? cellText(like, role.author) : ''
  }
  const cells = Array.from({ length: columns }, (_, i) => {
    const r = (Object.keys(role) as Role[]).find((k) => role[k] === i)
    const lines = ((r && values[r]) ?? '').split('\n')
    const model = (like ?? table.child(header)).child(i)
    return (like ? model.type : tableCell).create(
      like ? model.attrs : { colwidth: model.attrs.colwidth },
      lines.map((line) => paragraph.create(null, line ? editor.schema.text(line) : null))
    )
  })
  const row = editor.schema.nodes.tableRow.create(null, cells)

  const tr = editor.state.tr
  // A blank row kept ready after the last entry is filled instead.
  const next = newestFirst ? undefined : rows[used.length ? rows.indexOf(used[used.length - 1]) + 1 : 0]
  if (next) tr.replaceWith(next.pos, next.pos + next.row.nodeSize, row)
  else if (newestFirst) tr.insert(rows[0].pos, row)
  else tr.insert(pos + table.nodeSize - 1, row)
  editor.view.dispatch(closeHistory(tr))
  return true
}
