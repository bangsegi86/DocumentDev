import type { Editor } from '@tiptap/react'
import type { Node as PMNode } from '@tiptap/pm/model'
import { closeHistory } from '@tiptap/pm/history'
import { TableMap } from '@tiptap/pm/tables'
import { findTable } from './findTable'

/**
 * Number the rows of the table containing the selection.
 *
 * Without a number column yet, one is added at the front: `headerLabel` in the
 * header row(s), 1, 2, 3, … in the rest. If the first column's header already
 * is `headerLabel`, its cells are just renumbered. A first-column cell merged
 * over several rows counts once. Numbers are static; run again after adding
 * rows.
 */
export function addNumberColumn(editor: Editor, headerLabel: string): boolean {
  const found = findTable(editor.state)
  if (!found) return false
  const { table, pos } = found
  const { tableCell, tableHeader, paragraph } = editor.schema.nodes
  const map = TableMap.get(table)
  const first = (row: number): PMNode => table.nodeAt(map.map[row * map.width])!
  const isHeaderRow = (row: number): boolean => table.child(row).childCount > 0 && first(row).type === tableHeader
  const numberText = (n: string): PMNode => paragraph.create(null, editor.schema.text(n))
  const hasNumbers = isHeaderRow(0) && first(0).textContent.trim() === headerLabel.trim()

  const tr = editor.state.tr
  let n = 0
  // Collect in document order (for the numbering), apply from the end.
  const edits: (() => void)[] = []
  if (hasNumbers) {
    for (let row = 0; row < map.height; row++) {
      const cellPos = map.map[row * map.width]
      if (isHeaderRow(row) || (row > 0 && map.map[(row - 1) * map.width] === cellPos)) continue
      const label = String(++n)
      const from = pos + 1 + cellPos + 1
      const size = first(row).content.size
      edits.push(() => tr.replaceWith(from, from + size, numberText(label)))
    }
  } else {
    let rowPos = pos + 1
    for (let row = 0; row < map.height; row++) {
      const header = isHeaderRow(row)
      const text = header ? (row === 0 ? headerLabel : '') : String(++n)
      const at = rowPos + 1
      const cell = (header ? tableHeader : tableCell).create(null, text ? numberText(text) : paragraph.create())
      edits.push(() => tr.insert(at, cell))
      rowPos += table.child(row).nodeSize
    }
  }
  edits.reverse().forEach((edit) => edit())
  // Its own undo step, even right after another edit.
  if (tr.docChanged) editor.view.dispatch(closeHistory(tr))
  return true
}
