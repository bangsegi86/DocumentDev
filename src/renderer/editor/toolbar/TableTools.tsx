import type { Editor } from '@tiptap/react'
import { useI18n } from '../../i18n/I18nContext'
import { addNumberColumn } from '../tableNumber'
import { autoFitTable } from '../tableAutoFit'
import { Btn, ToolbarMenu, type MenuEntry } from './controls'
import {
  InsertRowAbove, InsertRowBelow, InsertColLeft, InsertColRight, DeleteRow, DeleteColumn, HeaderRow, DeleteTable,
  AutoFitTable, MergeCells, SplitCell
} from './tableIcons'

/** Table commands, shown while the cursor is in a table: the frequent ones as
 *  buttons, the rest named in Row / Column / Cell menus. */
export function TableTools({ editor }: { editor: Editor }): JSX.Element {
  const { t } = useI18n()
  const chain = (): ReturnType<Editor['chain']> => editor.chain().focus()
  const rows: MenuEntry[] = [
    { label: t('addRowBefore'), icon: <InsertRowAbove />, run: () => chain().addRowBefore().run() },
    { label: t('addRowAfter'), icon: <InsertRowBelow />, run: () => chain().addRowAfter().run() },
    { label: t('toggleHeaderRow'), icon: <HeaderRow />, run: () => chain().toggleHeaderRow().run() },
    { label: t('deleteRow'), icon: <DeleteRow />, run: () => chain().deleteRow().run(), danger: true }
  ]
  const cols: MenuEntry[] = [
    { label: t('addColBefore'), icon: <InsertColLeft />, run: () => chain().addColumnBefore().run() },
    { label: t('addColAfter'), icon: <InsertColRight />, run: () => chain().addColumnAfter().run() },
    { label: t('numberColumn'), icon: <span className="tb-no">№</span>, run: () => addNumberColumn(editor, t('numberColumnHeader')) },
    { label: t('deleteCol'), icon: <DeleteColumn />, run: () => chain().deleteColumn().run(), danger: true }
  ]
  const cells = (): MenuEntry[] => [
    { label: t('mergeCells'), icon: <MergeCells />, run: () => chain().mergeCells().run(), disabled: !editor.can().mergeCells(), hint: t('mergeCellsHint') },
    { label: t('splitCell'), icon: <SplitCell />, run: () => chain().splitCell().run(), disabled: !editor.can().splitCell() }
  ]
  return (
    <div className="tb-group tb-context" role="group" aria-label={t('tableTools')}>
      <span className="tb-context-label">{t('tableTools')}</span>
      <Btn onClick={() => chain().addRowAfter().run()} title={t('addRowAfter')}><InsertRowBelow /></Btn>
      <Btn onClick={() => chain().addColumnAfter().run()} title={t('addColAfter')}><InsertColRight /></Btn>
      <span className="tb-mini-sep" />
      <ToolbarMenu label={t('rowMenu')} entries={rows} />
      <ToolbarMenu label={t('colMenu')} entries={cols} />
      <ToolbarMenu label={t('cellMenu')} entries={cells} />
      <span className="tb-mini-sep" />
      <Btn onClick={() => autoFitTable(editor, t('numberColumnHeader'))} title={t('autoFitTable')}><AutoFitTable /></Btn>
      <Btn onClick={() => chain().deleteTable().run()} title={t('deleteTable')}><DeleteTable /></Btn>
    </div>
  )
}
