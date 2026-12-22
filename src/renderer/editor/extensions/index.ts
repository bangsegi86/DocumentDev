import StarterKit from '@tiptap/starter-kit'
import Table from '@tiptap/extension-table'
import TableRow from '@tiptap/extension-table-row'
import Link from '@tiptap/extension-link'
import Placeholder from '@tiptap/extension-placeholder'
import TextStyle from '@tiptap/extension-text-style'
import type { Extensions } from '@tiptap/core'
import { HeadingWithId } from './HeadingWithId'
import { SearchReplace } from './SearchReplace'
import { SmartPaste } from './SmartPaste'
import { FastCodeBlock } from './FastCodeBlock'
import { TableCellBg, TableHeaderBg } from './TableCellBg'
import { TextColor } from './TextColor'
import { ResizableImage } from './ResizableImage'
import { lowlight } from '../../lib/lowlight'

interface BuildOptions {
  /** Placeholder is editor-only; omit it when serializing for export. */
  placeholder?: string
  forExport?: boolean
  onImagesLost?: (count: number) => void
}

/**
 * Single source of truth for the editor schema. The SAME extension list must be
 * used by the live editor and by `generateHTML` on export, otherwise the
 * round-trip (re-opening an exported file) breaks.
 */
export function buildExtensions(options: BuildOptions = {}): Extensions {
  const extensions: Extensions = [
    StarterKit.configure({
      heading: false, // replaced by HeadingWithId below
      codeBlock: false // replaced by FastCodeBlock below
    }),
    HeadingWithId.configure({ levels: [1, 2, 3] }),
    FastCodeBlock.configure({ lowlight }),
    // cellMinWidth: in a narrow window a many-column table scrolls sideways
    // instead of squeezing every column to a letter wide (the default is 25px;
    // 64 stays under the 68px fixed number column). Editor only — the export
    // drops these inline widths.
    Table.configure({ resizable: true, cellMinWidth: 64 }),
    TableRow,
    TableHeaderBg,
    TableCellBg,
    ResizableImage.configure({ inline: false, allowBase64: true }),
    Link.configure({ openOnClick: false, autolink: true }),
    TextStyle,
    TextColor
  ]

  if (!options.forExport) {
    extensions.push(
      Placeholder.configure({
        placeholder: options.placeholder ?? ''
      }),
      SearchReplace,
      SmartPaste.configure({ onImagesLost: options.onImagesLost ?? (() => {}) })
    )
  }

  return extensions
}
