import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { IPC, type OpenResult, type ProjectInfo } from '../../shared/types'
import { currentLang, getSettings } from '../settings'
import { readDocument } from '../docFiles'
import {
  claimDocId, closeProject, currentProject, deleteVersion, isProjectDocument, listVersions, nameVersion, openProject,
  projectRoot, readVersion
} from '../projects'

export function registerProjectHandlers(): void {
  ipcMain.handle(IPC.projectCurrent, () => currentProject())

  ipcMain.handle(IPC.projectChoose, async (event): Promise<ProjectInfo | null> => {
    const win = BrowserWindow.fromWebContents(event.sender)!
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: currentLang() === 'ko' ? '프로젝트 폴더 선택' : 'Choose a Project Folder',
      properties: ['openDirectory', 'createDirectory']
    })
    return canceled || !filePaths[0] ? null : openProject(filePaths[0])
  })

  // Only folders the user chose before (see openProject).
  ipcMain.handle(IPC.projectRecent, () => getSettings().recentProjects ?? [])
  ipcMain.handle(IPC.projectOpen, (_e, path: string) =>
    (getSettings().recentProjects ?? []).includes(path) ? openProject(path) : null
  )
  ipcMain.handle(IPC.projectClose, () => closeProject())
  ipcMain.handle(IPC.projectReveal, () => {
    const root = projectRoot()
    if (root) void shell.openPath(root)
  })
  ipcMain.handle(IPC.projectOpenDoc, async (_e, path: string): Promise<OpenResult> =>
    isProjectDocument(path) ? readDocument(path) : { canceled: false, error: 'ENOTALLOWED' }
  )

  ipcMain.handle(IPC.claimDocId, (_e, path: string, docId: unknown) => claimDocId(String(path), docId))
  ipcMain.handle(IPC.versionList, (_e, path: string, docId: unknown) => listVersions(String(path), docId))
  ipcMain.handle(IPC.versionRead, (_e, docId: unknown, id: string) => readVersion(docId, String(id)))
  ipcMain.handle(IPC.versionName, (_e, path: string, label: unknown, note: unknown) => nameVersion(String(path), label, note))
  ipcMain.handle(IPC.versionDelete, (_e, docId: unknown, id: string) => deleteVersion(docId, String(id)))
}
