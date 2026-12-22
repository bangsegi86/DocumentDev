import type { Editor } from '@tiptap/react'
import type { DocFile } from '@shared/types'
import { useDocumentStore } from './documentStore'
import { exportHtml } from '../export/exportHtml'
import { askChoice, showAlert } from '../ui/dialogs'
import { ko } from '../i18n/ko'
import { en } from '../i18n/en'

type Dict = Record<keyof typeof ko, string>

/** The UI dictionary for the current language (outside React components). */
export function dict(): Dict {
  return useDocumentStore.getState().lang === 'ko' ? ko : en
}

/** What a file-system error code means for the person reading it. */
function reason(code: string | undefined): string {
  const d = dict()
  switch (code) {
    case 'ENOSPC':
      return d.errNoSpace
    case 'EACCES':
    case 'EPERM':
    case 'EROFS':
      return d.errNoPermission
    case 'EBUSY':
      return d.errBusy
    case 'ENEWER':
      return d.errNewerStore
    case 'ENOENT':
      return d.errNotFound
    default:
      return d.errUnknown + (code ? ` (${code})` : '')
  }
}

export function alertFailure(title: string, code: string | undefined, hint = ''): Promise<void> {
  return showAlert({ title, message: [reason(code), hint].filter(Boolean).join('\n'), ok: dict().ok })
}

function alertException(title: string, e: unknown): Promise<void> {
  window.api.logError(e instanceof Error ? (e.stack ?? e.message) : String(e))
  return showAlert({ title, message: dict().errUnknown, ok: dict().ok })
}

/**
 * Write a document to `path`. If another program changed the file since it
 * was opened/saved, ask before overwriting. @returns true if written.
 */
export async function writeDocumentFile(path: string, html: string, force = false): Promise<boolean> {
  const d = dict()
  let res = await window.api.saveFile(path, html, force)
  if (res.conflict) {
    const choice = await askChoice({
      title: d.fileChangedTitle,
      message: d.fileChangedOnDisk,
      buttons: [
        { value: 'cancel', label: d.cancel },
        { value: 'overwrite', label: d.overwrite, kind: 'danger' }
      ]
    })
    if (choice !== 'overwrite') return false
    res = await window.api.saveFile(path, html, true)
  }
  if (res.error) await alertFailure(d.saveFailed, res.error, d.saveFailedHint)
  return !res.canceled
}

export function currentDocFile(editor: Editor): DocFile {
  const { title, lang, theme } = useDocumentStore.getState()
  return { version: 1, title, lang, theme, tiptapDoc: editor.getJSON() }
}

/** A file name (without extension) from the document title that is valid on
 *  Windows, macOS and Linux. */
export function safeBaseName(title: string): string {
  const cleaned = title
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
    .trim()
    .slice(0, 120)
    .replace(/[. ]+$/, '')
  if (!cleaned) return dict().untitled
  return /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(cleaned) ? `_${cleaned}` : cleaned
}

const liveName = (): string => safeBaseName(useDocumentStore.getState().title)

/** Save the document as an A4 PDF (same look as the exported page, laid out
 *  for paper by the document's print styles). */
export async function exportPdfDocument(editor: Editor): Promise<void> {
  try {
    const res = await window.api.exportPdf(`${liveName()}.pdf`, exportHtml(currentDocFile(editor)), useDocumentStore.getState().lang)
    if (res.error) await alertFailure(dict().exportFailed, res.error)
  } catch (e) {
    await alertException(dict().exportFailed, e)
  }
}

/** Open the system print dialog for the document. */
export async function printCurrentDocument(editor: Editor): Promise<void> {
  try {
    await window.api.print(exportHtml(currentDocFile(editor)))
  } catch (e) {
    await alertException(dict().printFailed, e)
  }
}

export async function exportWordDocument(editor: Editor): Promise<void> {
  try {
    // Loaded on first use: the Word library is large and rarely needed.
    const { exportDocx } = await import('../export/exportDocx')
    const res = await window.api.saveWord(`${liveName()}.docx`, await exportDocx(currentDocFile(editor)))
    if (res.error) await alertFailure(dict().exportFailed, res.error)
  } catch (e) {
    await alertException(dict().exportFailed, e)
  }
}
