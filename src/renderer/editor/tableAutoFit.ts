import type { Editor } from '@tiptap/react'
import { closeHistory } from '@tiptap/pm/history'
import { TableMap } from '@tiptap/pm/tables'
import { findTable } from './findTable'

/** Fixed width (px) for the number column — wide enough for the "번호/No."
 *  header and a 2-digit value to stay on a single line. */
const NUMBER_COL_WIDTH = 68
const MIN_COL_WIDTH = 40

/**
 * Size the columns of the table containing the selection to their content:
 * the live <table> is briefly switched to automatic layout and measured, then
 * the widths are written as `colwidth` attributes (kept on export). A number
 * column (header === `numberLabel`) gets a fixed narrow width.
 *
 * Columns are taken from the table map, so merged cells — including a merged
 * header row — don't shift or drop columns.
 */
export function autoFitTable(editor: Editor, numberLabel: string): boolean {
  const { state, view } = editor
  const found = findTable(state)
  if (!found) return false
  const { table, pos } = found
  const map = TableMap.get(table)
  const n = map.width

  const dom = view.nodeDOM(pos) as HTMLElement | null
  const tableEl = dom && (dom.tagName === 'TABLE' ? dom : dom.querySelector('table'))
  if (!tableEl) return false

  const cols = Array.from(tableEl.querySelectorAll('col'))
  const prev = { widths: cols.map((c) => c.style.width), layout: tableEl.style.tableLayout, width: tableEl.style.width, min: tableEl.style.minWidth }
  cols.forEach((c) => (c.style.width = ''))
  tableEl.style.tableLayout = 'auto'
  tableEl.style.width = '100%'
  tableEl.style.minWidth = ''
  const total = tableEl.getBoundingClientRect().width
  // A column's width shows on any cell that covers only that column.
  const measured = Array.from({ length: n }, (_, col) => {
    for (let row = 0; row < map.height; row++) {
      const cellPos = map.map[row * n + col]
      if (table.nodeAt(cellPos)!.attrs.colspan === 1) {
        return (view.nodeDOM(pos + 1 + cellPos) as HTMLElement).getBoundingClientRect().width
      }
    }
    return total / n
  })
  cols.forEach((c, i) => (c.style.width = prev.widths[i]))
  tableEl.style.tableLayout = prev.layout
  tableEl.style.width = prev.width
  tableEl.style.minWidth = prev.min

  const sum = measured.reduce((a, b) => a + b, 0)
  if (!sum) return false
  const hasNumbers = n > 1 && table.nodeAt(map.map[0])!.textContent.trim() === numberLabel.trim()
  const scale = hasNumbers ? (total - NUMBER_COL_WIDTH) / Math.max(1, sum - measured[0]) : total / sum
  const widths = measured.map((w, i) =>
    hasNumbers && i === 0 ? NUMBER_COL_WIDTH : Math.max(MIN_COL_WIDTH, Math.round(w * scale))
  )

  // Node sizes don't change, so positions stay valid across setNodeMarkup.
  const tr = state.tr
  for (const cellPos of new Set(map.map)) {
    const cell = table.nodeAt(cellPos)!
    const left = map.findCell(cellPos).left
    tr.setNodeMarkup(pos + 1 + cellPos, undefined, {
      ...cell.attrs,
      colwidth: widths.slice(left, left + cell.attrs.colspan)
    })
  }
  // Its own undo step, even right after another edit.
  view.dispatch(closeHistory(tr))
  return true
}
