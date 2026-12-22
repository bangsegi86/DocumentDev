import { dialog, BrowserWindow } from 'electron'
import { readFile } from 'fs/promises'
import { basename, extname, join } from 'path'
import { FILE_EXTENSION } from '../../shared/constants'
import { readDocument, writeDocument, allowPath, writeFailed } from '../docFiles'
import { atomicWrite } from '../atomicWrite'
import { currentLang } from '../settings'
import { projectRoot } from '../projects'
import type { OpenResult, SaveResult, ImageResult } from '../../shared/types'

const FILTERS = [{ name: 'HTML', extensions: [FILE_EXTENSION, 'htm'] }]

const tr = (ko: string, en: string): string => (currentLang() === 'ko' ? ko : en)

const IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp'
}

export async function openImageDialog(win: BrowserWindow): Promise<ImageResult> {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: tr('그림 넣기', 'Insert Image'),
    filters: [{ name: tr('그림', 'Images'), extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'] }],
    properties: ['openFile']
  })
  if (canceled || filePaths.length === 0) return { canceled: true }
  const path = filePaths[0]
  const mime = IMAGE_MIME[extname(path).toLowerCase()] ?? 'application/octet-stream'
  const buf = await readFile(path).catch(() => null)
  if (!buf) return { canceled: true }
  return { canceled: false, dataUri: `data:${mime};base64,${buf.toString('base64')}` }
}

export async function openFileDialog(win: BrowserWindow): Promise<OpenResult> {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: tr('문서 열기', 'Open Document'),
    filters: FILTERS,
    properties: ['openFile']
  })
  if (canceled || filePaths.length === 0) return { canceled: true }
  return readDocument(filePaths[0])
}

export async function saveFile(path: string, contents: string, force = false): Promise<SaveResult> {
  return writeDocument(path, contents, force)
}

/** Ask where to save a document. The path may then be written (the dialog has
 *  already confirmed replacing an existing file). */
export async function pickSavePathDialog(win: BrowserWindow, suggestedName: string): Promise<string | null> {
  const folder = projectRoot()
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: tr('다른 이름으로 저장', 'Save As'),
    defaultPath: folder ? join(folder, basename(suggestedName)) : suggestedName,
    filters: FILTERS
  })
  if (canceled || !filePath) return null
  allowPath(filePath)
  return filePath
}

export async function saveWordDialog(
  win: BrowserWindow,
  suggestedName: string,
  contents: Uint8Array
): Promise<SaveResult> {
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: tr('워드로 내보내기', 'Export as Word'),
    defaultPath: suggestedName,
    filters: [{ name: 'Word', extensions: ['docx'] }]
  })
  if (canceled || !filePath) return { canceled: true }
  try {
    await atomicWrite(filePath, Buffer.from(contents))
  } catch (e) {
    return writeFailed(filePath, e)
  }
  return { canceled: false, path: filePath }
}
