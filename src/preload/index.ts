import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { IPC, type DocApi, type Lang, type MenuAction, type OpenResult } from '../shared/types'

const langArg = process.argv.find((a) => a.startsWith('--docdev-lang='))

const api: DocApi = {
  initialLang: langArg?.endsWith('=en') ? 'en' : 'ko',
  openFile: () => ipcRenderer.invoke(IPC.fileOpen),
  saveFile: (path, contents, force) => ipcRenderer.invoke(IPC.fileSave, path, contents, force),
  pickSavePath: (suggestedName) => ipcRenderer.invoke(IPC.filePickSavePath, suggestedName),
  saveWord: (suggestedName, contents) =>
    ipcRenderer.invoke(IPC.fileSaveWord, suggestedName, contents),
  exportPdf: (suggestedName, html, lang) => ipcRenderer.invoke(IPC.fileExportPdf, suggestedName, html, lang),
  print: (html) => ipcRenderer.invoke(IPC.filePrint, html),
  openImage: () => ipcRenderer.invoke(IPC.imageOpen),
  // The path comes from the dropped File itself (webUtils), never from page
  // script, so a page can't make the main process read or allow any path.
  openDroppedFile: async (file: File) => {
    const path = webUtils.getPathForFile(file)
    if (!path) return { canceled: false, error: 'NOPATH' }
    return ipcRenderer.invoke(IPC.openDropped, path)
  },
  setMenuLang: (lang: Lang) => ipcRenderer.send(IPC.setMenuLang, lang),
  onMenuAction: (handler) => {
    const listener = (_e: unknown, action: MenuAction): void => handler(action)
    ipcRenderer.on(IPC.menuAction, listener)
    return () => ipcRenderer.removeListener(IPC.menuAction, listener)
  },
  setDirty: (dirty: boolean) => ipcRenderer.send(IPC.docDirty, dirty),
  onSaveForClose: (handler) => {
    const listener = (): void => handler()
    ipcRenderer.on(IPC.saveForClose, listener)
    return () => ipcRenderer.removeListener(IPC.saveForClose, listener)
  },
  saveForCloseResult: (saved: boolean) => ipcRenderer.send(IPC.saveForCloseResult, saved),
  recoveryWrite: (id: string, json: string) => ipcRenderer.invoke(IPC.recoveryWrite, id, json),
  recoveryDelete: (id: string) => ipcRenderer.invoke(IPC.recoveryDelete, id),
  recoveryWriteImage: (id: string, index: number, dataUri: string) =>
    ipcRenderer.invoke(IPC.recoveryWriteImage, id, index, dataUri),
  recoveryList: () => ipcRenderer.invoke(IPC.recoveryList),
  recoveryClear: () => ipcRenderer.invoke(IPC.recoveryClear),
  recentList: () => ipcRenderer.invoke(IPC.recentList),
  openRecent: (path: string) => ipcRenderer.invoke(IPC.recentOpen, path),
  clearRecent: () => ipcRenderer.invoke(IPC.recentClear),
  onOpenFromOS: (handler) => {
    const listener = (_e: unknown, res: OpenResult): void => handler(res)
    ipcRenderer.on(IPC.openFromOS, listener)
    return () => ipcRenderer.removeListener(IPC.openFromOS, listener)
  },
  rendererReady: () => ipcRenderer.send(IPC.rendererReady),
  setSpellcheck: (on: boolean) => ipcRenderer.send(IPC.setSpellcheck, on),
  projectCurrent: () => ipcRenderer.invoke(IPC.projectCurrent),
  projectChoose: () => ipcRenderer.invoke(IPC.projectChoose),
  projectRecent: () => ipcRenderer.invoke(IPC.projectRecent),
  projectOpen: (path) => ipcRenderer.invoke(IPC.projectOpen, path),
  projectClose: () => ipcRenderer.invoke(IPC.projectClose),
  projectReveal: () => ipcRenderer.invoke(IPC.projectReveal),
  projectOpenDoc: (path) => ipcRenderer.invoke(IPC.projectOpenDoc, path),
  onProjectChanged: (handler) => {
    const listener = (_e: unknown, error?: string): void => handler(error)
    ipcRenderer.on(IPC.projectChanged, listener)
    return () => ipcRenderer.removeListener(IPC.projectChanged, listener)
  },
  claimDocId: (path, docId) => ipcRenderer.invoke(IPC.claimDocId, path, docId),
  versionList: (path, docId) => ipcRenderer.invoke(IPC.versionList, path, docId),
  versionRead: (docId, id) => ipcRenderer.invoke(IPC.versionRead, docId, id),
  versionName: (path, label, note) => ipcRenderer.invoke(IPC.versionName, path, label, note),
  versionDelete: (docId, id) => ipcRenderer.invoke(IPC.versionDelete, docId, id),
  logError: (message: string) => ipcRenderer.send(IPC.logError, message)
}

contextBridge.exposeInMainWorld('api', api)
