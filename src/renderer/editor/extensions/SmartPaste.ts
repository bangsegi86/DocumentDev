import { Extension } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import { Slice } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'
import { isInTable } from '@tiptap/pm/tables'
import { cleanOfficeHtml, isOfficeHtml } from './wordHtml'

/** Parse tab-separated text (Notepad, database tools, a spreadsheet's plain
 *  text), honouring "quoted" cells with line breaks. */
export function parseTsv(text: string): string[][] {
  const rows: string[][] = [[]]
  const re = /(?:^|(?<=[\t\n]))"((?:[^"]|"")*)"(?=\t|\n|$)|([^\t\n]*)/y
  const src = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '')
  let i = 0
  for (;;) {
    re.lastIndex = i
    const m = re.exec(src)!
    rows[rows.length - 1].push(m[1] !== undefined ? m[1].replace(/""/g, '"') : m[2])
    i = re.lastIndex
    if (i >= src.length) return rows
    if (src[i] === '\n') rows.push([])
    i++
  }
}

/** Rows if the text is clearly a table: same number (2+) of columns in every
 *  row, and not merely indented lines. */
export function asTable(text: string, inTable: boolean): string[][] | null {
  if (!text.includes('\t')) return null
  const rows = parseTsv(text)
  const cols = rows[0].length
  if (cols < 2 || rows.some((r) => r.length !== cols)) return null
  if (rows.length < 2 && !inTable) return null
  if (rows.every((r) => r[0].trim() === '')) return null
  return rows
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')

export interface SmartPasteOptions {
  /** Called when pictures in Word content could not be brought along. */
  onImagesLost: (count: number) => void
}

/**
 * Makes content from other programs arrive the way it looks there: Word lists
 * and pictures, tab-separated text as table cells, a single copied
 * spreadsheet cell as plain text. Ctrl+Shift+V still pastes raw text.
 */
export const SmartPaste = Extension.create<SmartPasteOptions>({
  name: 'smartPaste',
  priority: 1000, // before the table and image paste handlers

  addOptions() {
    return { onImagesLost: () => {} }
  },

  addProseMirrorPlugins() {
    const { onImagesLost } = this.options
    let rtf = ''
    let nested = false
    const rawPaste = (view: EditorView): boolean =>
      (view as unknown as { input: { shiftKey: boolean } }).input.shiftKey
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            paste: (_view, event) => {
              rtf = event.clipboardData?.getData('text/rtf') ?? ''
              return false
            }
          },
          transformPastedHTML: (html) => {
            if (!isOfficeHtml(html)) return html
            const res = cleanOfficeHtml(html, rtf)
            if (res.lostImages) setTimeout(() => onImagesLost(res.lostImages))
            return res.html
          },
          transformPasted: (slice, view) => {
            // One spreadsheet cell pasted into text: its content, not a 1×1 table.
            const table = slice.content.childCount === 1 ? slice.content.firstChild! : null
            if (table?.type.name !== 'table' || isInTable(view.state)) return slice
            if (table.childCount !== 1 || table.firstChild!.childCount !== 1) return slice
            const cell = table.firstChild!.firstChild!
            return cell.firstChild?.isTextblock && cell.lastChild?.isTextblock ? new Slice(cell.content, 1, 1) : slice
          },
          handlePaste: (view, event) => {
            if (nested || rawPaste(view)) return false
            const data = event.clipboardData
            if (!data || data.getData('text/html')) return false
            if (view.state.selection.$from.parent.type.spec.code) return false
            const rows = asTable(data.getData('text/plain'), isInTable(view.state))
            if (!rows) return false
            const html = `<table>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>`
            nested = true
            try {
              return view.pasteHTML(html, event)
            } finally {
              nested = false
            }
          }
        }
      })
    ]
  }
})
