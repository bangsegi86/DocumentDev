import type { JSONContent } from '@tiptap/core'

export type Lang = 'ko' | 'en'

/** Per-document visual theme. Defaults mirror the Mushiny "RMS Interface Doc" look. */
export interface ThemeSettings {
  titleText: string
  /** Optional square logo/CI shown left of the title in the top bar (data URI). */
  logoDataUrl: string
  topBarColor: string
  topBarTextColor: string
  sidebarColor: string
  sidebarTextColor: string
  // Per-level heading styles (주제 / 부제 / 소제).
  h1Color: string
  h1Bold: boolean
  h1Italic: boolean
  h2Color: string
  h2Bold: boolean
  h2Italic: boolean
  h3Color: string
  h3Bold: boolean
  h3Italic: boolean
  linkColor: string
  tableBorderColor: string
  tableHeaderBackground: string
  codeBlockBackground: string
  breadcrumbColor: string
  bodyTextColor: string
  bodyFont: string
  bodyFontSize: string
  /** How the exported page opens: one long scrolling page, or one chapter
   *  (주제/H1) at a time, switched from the contents list. */
  viewMode: 'scroll' | 'sections'
}

/** The complete editable document, embedded inside the exported .html as JSON. */
export interface DocFile {
  /** Identifies the document across renames, for its version history. */
  docId?: string
  /** 1 = self-contained payload; 2 = payload references images already in the
   *  visible HTML (written only when the doc has embedded images). In memory
   *  (after extractPayload) a document is always version 1. */
  version: 1 | 2
  title: string
  lang: Lang
  theme: ThemeSettings
  tiptapDoc: JSONContent
}

/** The open project: a folder and the documents in it. */
export interface ProjectInfo {
  root: string
  name: string
  docs: ProjectDoc[]
}
export interface ProjectDoc {
  path: string
  name: string
  /** Subfolder within the project, '' at the top. */
  folder: string
  /** Label of the last named version, if any. */
  latest: string | null
  /** Saved again since that version. */
  changedSince: boolean
}

/** One kept version of a document. */
export interface VersionInfo {
  id: string
  time: number
  /** Named by the user; otherwise kept automatically on save. */
  named: boolean
  label: string | null
  note: string
  title: string
}

/** Result of opening a file from disk. */
export interface OpenResult {
  canceled: boolean
  path?: string
  contents?: string
  /** Set when the file could not be read (e.g. 'ENOENT' — moved or deleted). */
  error?: string
}

/** Result of a save/saveAs operation. */
export interface SaveResult {
  canceled: boolean
  path?: string
  /** The file was changed on disk by another program since it was opened or
   *  last saved; nothing was written. Retry with force to overwrite. */
  conflict?: boolean
  /** Set when nothing was written, e.g. 'ENOTALLOWED' for a path the user
   *  never chose in a dialog or opened. */
  error?: string
}

/** Result of picking an image file (returned as a base64 data URI). */
export interface ImageResult {
  canceled: boolean
  dataUri?: string
}

/** IPC channel names shared by main, preload and renderer. */
export const IPC = {
  fileOpen: 'file:open',
  fileSave: 'file:save',
  filePickSavePath: 'file:pickSavePath',
  fileSaveWord: 'file:saveWord',
  fileExportPdf: 'file:exportPdf',
  filePrint: 'file:print',
  imageOpen: 'image:open',
  menuAction: 'menu:action',
  setMenuLang: 'menu:setLang',
  // Unsaved-changes guard on window close.
  docDirty: 'doc:dirty',
  saveForClose: 'doc:saveForClose',
  saveForCloseResult: 'doc:saveForCloseResult',
  // Crash-recovery autosave store (in userData).
  recoveryWrite: 'recovery:write',
  recoveryDelete: 'recovery:delete',
  recoveryList: 'recovery:list',
  recoveryWriteImage: 'recovery:writeImage',
  recoveryClear: 'recovery:clear',
  // Recent documents / documents opened by the OS ("Open with", menu).
  recentList: 'recent:list',
  recentOpen: 'recent:open',
  recentClear: 'recent:clear',
  openFromOS: 'file:openFromOS',
  openDropped: 'file:openDropped',
  rendererReady: 'app:rendererReady',
  projectCurrent: 'project:current',
  projectChoose: 'project:choose',
  projectRecent: 'project:recent',
  projectOpen: 'project:open',
  projectClose: 'project:close',
  projectReveal: 'project:reveal',
  projectOpenDoc: 'project:openDoc',
  projectChanged: 'project:changed',
  claimDocId: 'version:claimDocId',
  versionList: 'version:list',
  versionRead: 'version:read',
  versionName: 'version:name',
  versionDelete: 'version:delete',
  setSpellcheck: 'app:setSpellcheck',
  logError: 'app:logError'
} as const

/** Actions the native menu can dispatch into the renderer. */
export type MenuAction =
  | 'new'
  | 'open'
  | 'save'
  | 'saveAs'
  | 'exportWord'
  | 'exportPdf'
  | 'print'
  | 'find'
  | 'toggleSpellcheck'
  | 'undo'
  | 'redo'
  | 'closeTab'
  | 'nextTab'
  | 'prevTab'
  | 'shortcuts'
  | 'openProject'
  | 'versions'
  | 'toggleLang'

/** API surface exposed to the renderer via the preload contextBridge. */
export interface DocApi {
  /** UI language to start in (remembered choice, else the OS language). */
  initialLang: Lang
  openFile(): Promise<OpenResult>
  saveFile(path: string, contents: string, force?: boolean): Promise<SaveResult>
  /** Ask where to save; the chosen path may then be written with saveFile. */
  pickSavePath(suggestedName: string): Promise<string | null>
  /** Save a .docx file (binary). */
  saveWord(suggestedName: string, contents: Uint8Array): Promise<SaveResult>
  /** Render the exported HTML to an A4 PDF (asks where to save). */
  exportPdf(suggestedName: string, html: string, lang: Lang): Promise<SaveResult>
  /** Open the system print dialog for the exported HTML. */
  print(html: string): Promise<boolean>
  openImage(): Promise<ImageResult>
  /**
   * Open a document file the user dropped on the window. The main process
   * reads it (so it can be saved back in place, like a file chosen in the
   * Open dialog). error 'NOPATH' = the item has no file on disk (e.g. from a
   * zip or mail attachment); the caller then reads it as an unsaved copy.
   */
  openDroppedFile(file: File): Promise<OpenResult>
  setMenuLang(lang: Lang): void
  onMenuAction(handler: (action: MenuAction) => void): () => void
  /** Tell the main process whether the document has unsaved changes. */
  setDirty(dirty: boolean): void
  /** Main asks the renderer to save before closing; reply via saveForCloseResult. */
  onSaveForClose(handler: () => void): () => void
  saveForCloseResult(saved: boolean): void
  /** Crash-recovery autosave: per-tab snapshots persisted in userData. */
  recoveryWrite(id: string, json: string): Promise<void>
  recoveryDelete(id: string): Promise<void>
  /** Keep one of a tab's pictures; its snapshots refer to it by index. */
  recoveryWriteImage(id: string, index: number, dataUri: string): Promise<void>
  recoveryList(): Promise<{ json: string; images: string[] }[]>
  recoveryClear(): Promise<void>
  /** Recent documents, newest first. */
  recentList(): Promise<string[]>
  openRecent(path: string): Promise<OpenResult>
  clearRecent(): Promise<void>
  /** Documents the OS / native menu asks to open (Open with, recent menu). */
  onOpenFromOS(handler: (res: OpenResult) => void): () => void
  /** Tell the main process the editor is ready to receive documents. */
  rendererReady(): void
  setSpellcheck(on: boolean): void

  // ---- Projects and versions ----
  /** The open project (the last one, on start), freshly listed. */
  projectCurrent(): Promise<ProjectInfo | null>
  projectChoose(): Promise<ProjectInfo | null>
  projectRecent(): Promise<string[]>
  projectOpen(path: string): Promise<ProjectInfo | null>
  projectClose(): Promise<void>
  projectReveal(): Promise<void>
  projectOpenDoc(path: string): Promise<OpenResult>
  /** Documents or versions changed; `error` if a version couldn't be kept. */
  onProjectChanged(handler: (error?: string) => void): () => void
  /** The id to save a document under at `path` (new for copies). */
  claimDocId(path: string, docId: string | null): Promise<string>
  versionList(path: string, docId: string | null): Promise<VersionInfo[]>
  versionRead(docId: string, id: string): Promise<DocFile | null>
  /** Name the saved state of the file. Resolves to an error code or null. */
  versionName(path: string, label: string, note: string): Promise<string | null>
  versionDelete(docId: string, id: string): Promise<boolean>
  /** Record an unexpected UI error in the local log file. */
  logError(message: string): void
}
