import { Menu, BrowserWindow, app, dialog, shell } from 'electron'
import { existsSync, mkdirSync } from 'fs'
import { join } from 'path'
import { IPC, type Lang, type MenuAction } from '../shared/types'
import { getRecent, clearRecent } from './docFiles'
import { openInApp } from './openQueue'
import { currentLang, updateSettings } from './settings'
import { logDir } from './log'
import { APP_NAME } from '../shared/constants'

type Labels = Record<string, string>

const STRINGS: Record<Lang, Labels> = {
  ko: {
    file: '파일',
    new: '새 문서',
    open: '열기…',
    save: '저장',
    saveAs: '다른 이름으로 저장…',
    exportWord: '워드로 내려받기…',
    exportPdf: 'PDF로 내보내기…',
    print: '인쇄…',
    recent: '최근 문서',
    noRecent: '최근 문서 없음',
    clearRecent: '목록 지우기',
    quit: '종료',
    view: '보기',
    spellcheck: '맞춤법 검사',
    toggleLang: '언어 전환 (한/영)',
    reload: '새로고침',
    devtools: '개발자 도구',
    edit: '편집',
    undo: '실행 취소',
    redo: '다시 실행',
    cut: '잘라내기',
    copy: '복사',
    paste: '붙여넣기',
    selectAll: '모두 선택',
    find: '찾기…',
    openProject: '프로젝트 폴더 열기…',
    versions: '버전 기록',
    closeTab: '탭 닫기',
    nextTab: '다음 탭',
    prevTab: '이전 탭',
    help: '도움말',
    shortcuts: '키보드 단축키',
    logs: '오류 기록 폴더 열기',
    licenses: '오픈소스 라이선스',
    about: 'DocumentDev 정보',
    version: '버전',
    aboutDetail: '파일 하나로 공유하는 HTML 문서 편집기입니다.\n문서는 이 컴퓨터에만 저장되며 외부로 전송되지 않습니다.'
  },
  en: {
    file: 'File',
    new: 'New',
    open: 'Open…',
    save: 'Save',
    saveAs: 'Save As…',
    exportWord: 'Download as Word…',
    exportPdf: 'Export as PDF…',
    print: 'Print…',
    recent: 'Open Recent',
    noRecent: 'No recent documents',
    clearRecent: 'Clear Menu',
    quit: 'Quit',
    view: 'View',
    spellcheck: 'Spell Check',
    toggleLang: 'Toggle Language (KO/EN)',
    reload: 'Reload',
    devtools: 'Developer Tools',
    edit: 'Edit',
    undo: 'Undo',
    redo: 'Redo',
    cut: 'Cut',
    copy: 'Copy',
    paste: 'Paste',
    selectAll: 'Select All',
    find: 'Find…',
    openProject: 'Open Project Folder…',
    versions: 'Version History',
    closeTab: 'Close Tab',
    nextTab: 'Next Tab',
    prevTab: 'Previous Tab',
    help: 'Help',
    shortcuts: 'Keyboard Shortcuts',
    logs: 'Open Error Log Folder',
    licenses: 'Open Source Licenses',
    about: 'About DocumentDev',
    version: 'Version',
    aboutDetail: 'Editor for HTML documents you can share as a single file.\nDocuments stay on this computer and are never uploaded.'
  }
}

// Remembered here because the menu is rebuilt (e.g. on a language switch),
// which would otherwise reset the checkbox while spellcheck stays on.
let spellcheckOn = false

function send(action: MenuAction): void {
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  win?.webContents.send(IPC.menuAction, action)
}

/** Switch (and remember) the UI language; rebuilds the menu. */
export function setMenuLang(lang: Lang): void {
  if (lang !== 'ko' && lang !== 'en') return
  updateSettings({ lang })
  void buildMenu()
}

function showAbout(t: Labels): void {
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  if (!win) return
  void dialog.showMessageBox(win, {
    type: 'info',
    title: t.about,
    message: `${APP_NAME} ${app.getVersion()}`,
    detail: `${t.aboutDetail}\n\nElectron ${process.versions.electron} · Chromium ${process.versions.chrome}`,
    buttons: ['OK'],
    noLink: true
  })
}

/** Third-party license texts, installed next to the app. */
function noticesFile(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'THIRD-PARTY-NOTICES.txt')
    : join(app.getAppPath(), 'build', 'THIRD-PARTY-NOTICES.txt')
}

/** (Re)build the application menu, including the current recent-documents list. */
export async function buildMenu(): Promise<void> {
  const t = STRINGS[currentLang()]
  const isMac = process.platform === 'darwin'
  const recent = await getRecent()
  const recentItems: Electron.MenuItemConstructorOptions[] =
    recent.length === 0
      ? [{ label: t.noRecent, enabled: false }]
      : [
          ...recent.map((p) => ({ label: p, click: () => openInApp(p) })),
          { type: 'separator' as const },
          { label: t.clearRecent, click: () => void clearRecent() }
        ]

  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: t.file,
      submenu: [
        { label: t.new, accelerator: 'CmdOrCtrl+N', click: () => send('new') },
        { label: t.open, accelerator: 'CmdOrCtrl+O', click: () => send('open') },
        { label: t.recent, submenu: recentItems },
        { label: t.openProject, accelerator: 'CmdOrCtrl+Shift+O', click: () => send('openProject') },
        { type: 'separator' },
        { label: t.save, accelerator: 'CmdOrCtrl+S', click: () => send('save') },
        { label: t.saveAs, accelerator: 'CmdOrCtrl+Shift+S', click: () => send('saveAs') },
        { type: 'separator' },
        { label: t.exportPdf, accelerator: 'CmdOrCtrl+Shift+E', click: () => send('exportPdf') },
        { label: t.exportWord, accelerator: 'CmdOrCtrl+Shift+W', click: () => send('exportWord') },
        { type: 'separator' },
        { label: t.print, accelerator: 'CmdOrCtrl+P', click: () => send('print') },
        { type: 'separator' },
        { label: t.closeTab, accelerator: 'CmdOrCtrl+W', click: () => send('closeTab') },
        ...(isMac ? [] : [{ label: t.quit, role: 'quit' as const }])
      ]
    },
    {
      label: t.edit,
      submenu: [
        // Windows/Linux: the shortcut itself is handled in the page (editor or
        // text field); the menu item asks the page to do the same thing.
        ...(isMac
          ? [
              { label: t.undo, role: 'undo' as const },
              { label: t.redo, role: 'redo' as const }
            ]
          : [
              { label: t.undo, accelerator: 'Ctrl+Z', registerAccelerator: false, click: () => send('undo') },
              { label: t.redo, accelerator: 'Ctrl+Y', registerAccelerator: false, click: () => send('redo') }
            ]),
        { type: 'separator' },
        { label: t.cut, role: 'cut' },
        { label: t.copy, role: 'copy' },
        { label: t.paste, role: 'paste' },
        { label: t.selectAll, role: 'selectAll' },
        { type: 'separator' },
        { label: t.find, accelerator: 'CmdOrCtrl+F', click: () => send('find') }
      ]
    },
    {
      label: t.view,
      submenu: [
        {
          label: t.spellcheck,
          type: 'checkbox',
          checked: spellcheckOn,
          click: (item) => {
            spellcheckOn = item.checked
            send('toggleSpellcheck')
          }
        },
        { type: 'separator' },
        { label: t.versions, accelerator: 'CmdOrCtrl+Shift+H', click: () => send('versions') },
        { type: 'separator' },
        { label: t.nextTab, accelerator: 'Ctrl+Tab', click: () => send('nextTab') },
        { label: t.prevTab, accelerator: 'Ctrl+Shift+Tab', click: () => send('prevTab') },
        { type: 'separator' },
        { label: t.toggleLang, click: () => send('toggleLang') },
        // Development only: a reload would drop unsaved documents.
        ...(app.isPackaged
          ? []
          : [
              { type: 'separator' as const },
              { label: t.reload, role: 'reload' as const },
              { label: t.devtools, role: 'toggleDevTools' as const }
            ])
      ]
    },
    {
      label: t.help,
      submenu: [
        { label: t.shortcuts, accelerator: 'F1', click: () => send('shortcuts') },
        { type: 'separator' },
        {
          label: t.logs,
          click: () => {
            mkdirSync(logDir(), { recursive: true })
            void shell.openPath(logDir())
          }
        },
        { label: t.licenses, enabled: existsSync(noticesFile()), click: () => void shell.openPath(noticesFile()) },
        { type: 'separator' },
        { label: t.about, click: () => showAbout(t) }
      ]
    }
  ]

  if (isMac) {
    template.unshift({
      label: app.name,
      submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'quit' }]
    })
  }

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
