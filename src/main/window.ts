import { app, BrowserWindow, shell, ipcMain, dialog, screen, session, type Rectangle, type Session } from 'electron'
import { join } from 'path'
import { APP_NAME } from '../shared/constants'
import { IPC } from '../shared/types'
import { clearRecovery } from './ipc/recoveryHandlers'
import { markRendererNotReady } from './openQueue'
import { currentLang, getSettings, updateSettings, settingsSaved } from './settings'
import { logError } from './log'

// Tracked across the window's lifetime to guard against losing unsaved work.
let dirty = false
let forceClose = false
let quitting = false

app.on('before-quit', () => {
  quitting = true
})

const tr = (ko: string, en: string): string => (currentLang() === 'ko' ? ko : en)

ipcMain.on(IPC.docDirty, (_e, value: boolean) => {
  dirty = value === true
})
ipcMain.on(IPC.logError, (_e, message: unknown) => logError('renderer', String(message).slice(0, 8000)))
// Spell check needs dictionaries, which Chromium downloads. The app otherwise
// never uses the network, so no language is set until the user turns it on.
function applySpellcheck(s: Session, on: boolean): void {
  if (process.platform !== 'darwin') {
    const wanted = ['ko', 'en-US'].filter((l) => s.availableSpellCheckerLanguages.includes(l))
    s.setSpellCheckerLanguages(on ? wanted : [])
  }
  s.setSpellCheckerEnabled(on)
}
ipcMain.on(IPC.setSpellcheck, (e, on: boolean) => applySpellcheck(e.sender.session, on === true))

/** Only hand ordinary web and mail links to the OS. */
export function isSafeExternalUrl(url: string): boolean {
  try {
    return ['http:', 'https:', 'mailto:'].includes(new URL(url).protocol)
  } catch {
    return false
  }
}

/** The remembered window position, if it is still on a connected display. */
function savedBounds(): Partial<Rectangle> {
  const b = getSettings().bounds
  if (!b || ![b.x, b.y, b.width, b.height].every(Number.isFinite)) return {}
  const visible = screen.getAllDisplays().some(({ workArea: w }) => {
    const x = Math.min(b.x + b.width, w.x + w.width) - Math.max(b.x, w.x)
    const y = Math.min(b.y + b.height, w.y + w.height) - Math.max(b.y, w.y)
    return x > 200 && y > 100
  })
  return visible ? b : { width: b.width, height: b.height }
}

export function createWindow(): BrowserWindow {
  // Fresh window starts clean; the renderer re-reports dirty state on mount.
  dirty = false
  forceClose = false
  markRendererNotReady()

  applySpellcheck(session.defaultSession, false)
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    ...savedBounds(),
    minWidth: 900,
    minHeight: 600,
    title: APP_NAME,
    show: false,
    autoHideMenuBar: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      additionalArguments: [`--docdev-lang=${currentLang()}`]
    }
  })
  if (getSettings().maximized) win.maximize()

  win.on('ready-to-show', () => win.show())

  const finishClose = async (discard: boolean): Promise<void> => {
    if (forceClose) return
    forceClose = true
    // Must be gone before the app quits, or the next start offers to
    // "recover" work that was already saved or deliberately discarded.
    if (discard) await clearRecovery().catch((e) => logError('recovery', e))
    await settingsSaved()
    win.destroy()
    if (quitting) app.quit() // macOS: finish the quit the close guard paused
  }

  // Guard window close against unsaved changes (Save / Don't Save / Cancel).
  win.on('close', (e) => {
    if (!win.isMinimized()) updateSettings({ bounds: win.getNormalBounds(), maximized: win.isMaximized() })
    if (forceClose) return
    e.preventDefault()
    if (!dirty) {
      void finishClose(false)
      return
    }
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      buttons: [tr('저장', 'Save'), tr('저장 안 함', "Don't Save"), tr('취소', 'Cancel')],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
      title: tr('저장되지 않은 변경사항', 'Unsaved changes'),
      message: tr('변경사항을 저장하시겠습니까?', 'Do you want to save your changes?'),
      detail: tr('저장하지 않으면 변경사항이 사라집니다.', "Your changes will be lost if you don't save them.")
    })
    if (choice === 2) {
      quitting = false
      return // Cancel — stay open.
    }
    if (choice === 1) {
      void finishClose(true)
      return
    }
    // Save — ask the renderer to save, then close only if it succeeded.
    ipcMain.removeAllListeners(IPC.saveForCloseResult)
    ipcMain.once(IPC.saveForCloseResult, (_e2, saved: boolean) => {
      if (saved) void finishClose(true)
      else quitting = false
    })
    win.webContents.send(IPC.saveForClose)
  })

  // The editor process died (out of memory, GPU driver, …). Recovery
  // snapshots are on disk, so reloading offers the work back.
  win.webContents.on('render-process-gone', (_e, details) => {
    if (forceClose || win.isDestroyed() || details.reason === 'clean-exit') return
    logError('render-process-gone', `${details.reason} (${details.exitCode})`)
    dirty = false
    markRendererNotReady()
    dialog.showMessageBoxSync(win, {
      type: 'error',
      buttons: [tr('다시 열기', 'Reopen')],
      title: APP_NAME,
      message: tr('편집기가 예기치 않게 종료되었습니다.', 'The editor stopped unexpectedly.'),
      detail: tr('다시 열면 마지막으로 자동 보관된 내용을 복구할 수 있습니다.', 'Reopen it to recover the last automatically kept version.')
    })
    win.webContents.reload()
  })

  // Open external links in the system browser, never inside the app window —
  // and only web/mail links: file://, custom app protocols etc. are ignored.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  // Never let the app window navigate away from the editor (e.g. a file
  // dropped outside the editable area, or a stray link): that would replace
  // the UI and lose unsaved work. Dropped files are handled by the renderer.
  win.webContents.on('will-navigate', (e, url) => {
    const current = win.webContents.getURL()
    if (url !== current) e.preventDefault()
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return win
}
