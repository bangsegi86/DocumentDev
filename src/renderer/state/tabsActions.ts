import { closeHistory } from '@tiptap/pm/history'
import type { Editor } from '@tiptap/react'
import type { JSONContent } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { EditorState } from '@tiptap/pm/state'
import type { DocFile, Lang, OpenResult, ThemeSettings } from '@shared/types'
import { packImages, readPayload, safeJsonParse, unpackImages } from '@shared/fileFormat'
import { FILE_EXTENSION } from '@shared/constants'
import { useDocumentStore } from './documentStore'
import { useTabsStore, tabDocJSON, type TabRecord } from './tabsStore'
import { writeDocumentFile, currentDocFile, alertFailure, safeBaseName, dict } from './fileActions'
import { askChoice, showAlert } from '../ui/dialogs'
import { exportHtml } from '../export/exportHtml'
import { REFRESH_HEADING_IDS } from '../editor/extensions/HeadingWithId'
import { defaultTheme } from '../theme/defaultTheme'

let idSeq = 0
function genId(): string {
  idSeq += 1
  return `tab-${Date.now()}-${idSeq}`
}

function emptyTab(): TabRecord {
  return {
    id: genId(),
    filePath: null,
    docId: null,
    title: defaultTheme.titleText,
    theme: { ...defaultTheme },
    dirty: false,
    doc: null,
    state: null,
    scrollTop: 0
  }
}

/** Transaction meta flag telling listeners (e.g. the TOC) that the whole
 *  editor state was swapped for another tab's. */
export const TAB_SWITCH_META = 'docdevTabSwitch'

function contentPane(): HTMLElement | null {
  return document.querySelector('.doc-content')
}

/** Save the live active document (documentStore + the editor's whole state,
 *  including its undo history) into its tab record. No serialization. */
export function snapshotActive(editor: Editor): void {
  const ds = useDocumentStore.getState()
  const { activeId } = useTabsStore.getState()
  if (!activeId) return
  useTabsStore.getState().update(activeId, {
    filePath: ds.filePath,
    title: ds.title,
    theme: ds.theme,
    dirty: ds.dirty,
    state: editor.state,
    scrollTop: contentPane()?.scrollTop ?? 0
  })
}

/**
 * Document JSON → editor document, or null if it holds something this version
 * doesn't know. Callers must refuse such a file: showing it as an empty page
 * would let the next save wipe the original.
 */
function parseDoc(editor: Editor, json: JSONContent): PMNode | null {
  try {
    const doc = editor.schema.nodeFromJSON(json)
    return doc.type === editor.schema.topNodeType ? doc : null
  } catch (e) {
    window.api.logError(`unreadable document: ${String(e)}`)
    return null
  }
}

/** The record's saved editor state, or a fresh one (with an empty undo
 *  history) built from its initial content. */
function stateFor(editor: Editor, rec: TabRecord): EditorState {
  if (rec.state) return rec.state
  const doc = (rec.doc && parseDoc(editor, rec.doc)) || editor.schema.topNodeType.createAndFill()!
  return EditorState.create({ schema: editor.schema, doc, plugins: editor.state.plugins })
}

/**
 * Show a tab in the editor by swapping in its own EditorState. Unlike
 * setContent this does not create an undoable step, so Ctrl+Z can never pull
 * another tab's content into this one, and each tab keeps its own history.
 */
function loadRecord(editor: Editor, rec: TabRecord): void {
  const lang = useDocumentStore.getState().lang
  useDocumentStore.getState().loadDocument({
    filePath: rec.filePath,
    title: rec.title,
    lang,
    theme: rec.theme
  })
  editor.view.updateState(stateFor(editor, rec))
  // updateState emits no editor events; dispatch an empty, non-undoable
  // transaction so toolbar / TOC / menus refresh for the new content.
  editor.view.dispatch(
    editor.state.tr
      .setMeta('addToHistory', false)
      .setMeta('preventUpdate', true)
      .setMeta(TAB_SWITCH_META, true)
      .setMeta(REFRESH_HEADING_IDS, true)
  )
  if (rec.dirty) useDocumentStore.getState().markDirty()
  const top = rec.scrollTop
  requestAnimationFrame(() => {
    const pane = contentPane()
    if (pane) pane.scrollTop = top
  })
}

/** Seed the very first tab from whatever is currently in documentStore/editor. */
export function initTabs(editor: Editor): void {
  if (useTabsStore.getState().tabs.length > 0) return
  const ds = useDocumentStore.getState()
  const rec: TabRecord = {
    id: genId(),
    filePath: ds.filePath,
    docId: null,
    title: ds.title,
    theme: ds.theme,
    dirty: ds.dirty,
    doc: null,
    state: editor.state,
    scrollTop: 0
  }
  useTabsStore.getState().setAll([rec], rec.id)
}

export function activateTab(editor: Editor, id: string): void {
  if (id === useTabsStore.getState().activeId) return
  snapshotActive(editor)
  const rec = useTabsStore.getState().tabs.find((t) => t.id === id)
  if (!rec) return
  useTabsStore.getState().setActive(id)
  loadRecord(editor, rec)
}

export function newTab(editor: Editor): void {
  snapshotActive(editor)
  const rec = emptyTab()
  useTabsStore.getState().addTab(rec)
  loadRecord(editor, rec)
}

/** Open a file. Reuses the active tab if it's a pristine, empty "Untitled". */
export async function openTab(
  editor: Editor,
  given?: { path?: string | null; contents?: string; error?: string }
): Promise<void> {
  const res: OpenResult = given
    ? { canceled: false, path: given.path ?? undefined, contents: given.contents, error: given.error }
    : await window.api.openFile()
  if (res.canceled) return
  if (res.error || res.contents === undefined) {
    await alertFailure(dict().openFailed, res.error)
    return
  }
  // Already open? Just switch to that tab instead of opening a duplicate.
  const { tabs, activeId } = useTabsStore.getState()
  const livePath = useDocumentStore.getState().filePath
  const existing =
    res.path && tabs.find((t) => (t.id === activeId ? livePath : t.filePath) === res.path)
  if (existing) {
    activateTab(editor, existing.id)
    return
  }
  const read = readPayload(res.contents)
  const d = dict()
  if (!read.ok) {
    const message = { none: d.notDocDevFile, newer: d.newerFile, corrupt: d.corruptFile }[read.reason]
    await showAlert({ title: d.openFailed, message, ok: d.ok })
    return
  }
  const payload = read.doc
  if (!parseDoc(editor, payload.tiptapDoc)) {
    await showAlert({ title: d.openFailed, message: d.newerFile, ok: d.ok })
    return
  }
  const ds = useDocumentStore.getState()
  const reuseActive = !ds.filePath && !ds.dirty && editor.isEmpty
  const rec: TabRecord = {
    id: reuseActive ? useTabsStore.getState().activeId : genId(),
    filePath: res.path ?? null,
    docId: payload.docId ?? null,
    title: payload.title ?? '',
    theme: { ...defaultTheme, ...payload.theme },
    dirty: false,
    doc: payload.tiptapDoc,
    state: null,
    scrollTop: 0
  }
  if (reuseActive) {
    useTabsStore.getState().update(rec.id, rec)
  } else {
    snapshotActive(editor)
    useTabsStore.getState().addTab(rec)
  }
  loadRecord(editor, rec)
}

/** Close a tab; unsaved work asks Save / Don't save / Cancel first. */
export async function closeTab(editor: Editor, id: string): Promise<void> {
  const rec = useTabsStore.getState().tabs.find((t) => t.id === id)
  if (!rec) return
  const isDirty = id === useTabsStore.getState().activeId ? useDocumentStore.getState().dirty : rec.dirty
  if (isDirty) {
    activateTab(editor, id) // show what is being asked about
    const d = dict()
    const choice = await askChoice({
      title: d.closeUnsavedTitle.replace('{title}', useDocumentStore.getState().title || d.untitled),
      message: d.closeUnsavedMessage,
      buttons: [
        { value: 'save', label: d.save, kind: 'primary' },
        { value: 'discard', label: d.discard },
        { value: 'cancel', label: d.cancel }
      ]
    })
    if (choice === 'save') {
      if (!(await saveTab(editor, id))) return
    } else if (choice !== 'discard') return
  }
  const { tabs, activeId } = useTabsStore.getState()

  dropRecovery(id)
  const idx = tabs.findIndex((t) => t.id === id)
  const remaining = tabs.filter((t) => t.id !== id)

  if (remaining.length === 0) {
    const fresh = emptyTab()
    useTabsStore.getState().setAll([fresh], fresh.id)
    loadRecord(editor, fresh)
    return
  }
  if (id !== activeId) {
    useTabsStore.getState().setAll(remaining, activeId)
    return
  }
  const next = remaining[Math.min(idx, remaining.length - 1)]
  useTabsStore.getState().setAll(remaining, next.id)
  loadRecord(editor, next)
}

// ---- Crash-recovery autosave ----

interface RecoveryDoc {
  id: string
  filePath: string | null
  docId?: string | null
  title: string
  lang: Lang
  theme: ThemeSettings
  tiptapDoc: JSONContent | null
  savedAt: number
}

/** Last thing written to (or removed from) the recovery store, per tab. Compared
 *  by reference: ProseMirror docs and theme objects are immutable, so an
 *  unchanged reference means "nothing new to write". */
const recoveryWritten = new Map<string, { doc: unknown; theme: unknown; title: string } | 'clean'>()
let lastEditAt = 0

/** Record that the user just edited (autosave waits for a short idle gap). */
export function noteEdit(): void {
  lastEditAt = Date.now()
}

/**
 * Write recovery snapshots for dirty tabs that changed since their last write,
 * and drop them (once) for tabs that became clean. Skips while the user is
 * actively typing so serializing a large doc never lands mid-keystroke.
 * Does not touch the tabs store, so it never re-renders the UI.
 */
export function autosaveRecovery(editor: Editor, idleMs = 1500): void {
  if (Date.now() - lastEditAt < idleMs) return
  const ds = useDocumentStore.getState()
  const { tabs, activeId } = useTabsStore.getState()
  for (const t of tabs) {
    const isActive = t.id === activeId
    const dirty = isActive ? ds.dirty : t.dirty
    const prev = recoveryWritten.get(t.id)
    if (!dirty) {
      if (prev !== 'clean') {
        dropRecovery(t.id)
      }
      continue
    }
    const sig = isActive
      ? { doc: editor.state.doc, theme: ds.theme, title: ds.title }
      : { doc: t.state?.doc ?? t.doc, theme: t.theme, title: t.title }
    if (prev && prev !== 'clean' && prev.doc === sig.doc && prev.theme === sig.theme && prev.title === sig.title) {
      continue
    }
    const payload: RecoveryDoc = {
      id: t.id,
      filePath: isActive ? ds.filePath : t.filePath,
      docId: t.docId,
      title: sig.title,
      lang: ds.lang,
      theme: sig.theme,
      tiptapDoc: isActive ? editor.getJSON() : tabDocJSON(t),
      savedAt: Date.now()
    }
    recoveryWritten.set(t.id, sig)
    keepSnapshot(payload).catch(() => {
      // Not kept (disk full, …): forget it so the next pass tries again.
      if (recoveryWritten.get(t.id) === sig) recoveryWritten.delete(t.id)
    })
  }
}

/** Pictures already kept for each tab: data URI -> index. */
const keptImages = new Map<string, Map<string, number>>()

/** Write a snapshot. Its pictures (megabytes, and unchanging) are written
 *  once each and referred to, so a pause in typing never re-sends them. */
async function keepSnapshot(snap: RecoveryDoc): Promise<void> {
  const kept = keptImages.get(snap.id) ?? new Map<string, number>()
  keptImages.set(snap.id, kept)
  const wanted = new Set<string>()
  const collect = (n: JSONContent): void => {
    const src = n.type === 'image' ? n.attrs?.src : undefined
    if (typeof src === 'string' && src.startsWith('data:')) wanted.add(src)
    n.content?.forEach(collect)
  }
  if (snap.tiptapDoc) collect(snap.tiptapDoc)
  if (snap.theme.logoDataUrl) wanted.add(snap.theme.logoDataUrl)
  for (const src of wanted) {
    if (kept.has(src)) continue
    await window.api.recoveryWriteImage(snap.id, kept.size, src)
    if (keptImages.get(snap.id) !== kept) return // saved or closed meanwhile
    kept.set(src, kept.size)
  }
  await window.api.recoveryWrite(snap.id, JSON.stringify(packImages(snap, kept)))
}

/** Forget a tab's recovery snapshot (after it was saved or closed). */
export function dropRecovery(id: string): void {
  keptImages.delete(id)
  void window.api.recoveryDelete(id)
  recoveryWritten.set(id, 'clean')
}

/** True if any tab (active included) has unsaved changes. */
export function anyTabDirty(): boolean {
  if (useDocumentStore.getState().dirty) return true
  const { tabs, activeId } = useTabsStore.getState()
  return tabs.some((t) => t.id !== activeId && t.dirty)
}

let saving: Promise<unknown> = Promise.resolve()

/** Save one tab (Save As when `as`, or when it has no file yet).
 *  Saves run one after another. @returns true if the file was written. */
export function saveTab(editor: Editor, id: string, as = false): Promise<boolean> {
  const run = saving.then(() => doSave(editor, id, as))
  saving = run.catch(() => {})
  return run
}

async function doSave(editor: Editor, id: string, as: boolean): Promise<boolean> {
  const store = useTabsStore.getState
  const isActive = (): boolean => store().activeId === id
  const find = (): TabRecord | undefined => store().tabs.find((t) => t.id === id)
  const first = find()
  if (!first) return false
  const d = dict()
  let written: { doc: unknown; title: string; theme: ThemeSettings }
  let path = isActive() ? useDocumentStore.getState().filePath : first.filePath
  let docId: string

  try {
    const pick = !path || as
    if (pick) {
      const title = isActive() ? useDocumentStore.getState().title : first.title
      path = await window.api.pickSavePath(`${safeBaseName(title)}.${FILE_EXTENSION}`)
    }
    if (!path) return false
    docId = await window.api.claimDocId(path, first.docId)
    const rec = find()
    if (!rec) return false
    // Exactly what is being written; edits made while the disk is busy must
    // leave the document marked as unsaved.
    const ds = useDocumentStore.getState()
    const live = isActive()
    written = live
      ? { doc: editor.state.doc, title: ds.title, theme: ds.theme }
      : { doc: rec.state?.doc ?? rec.doc, title: rec.title, theme: rec.theme }
    const html = exportHtml({
      ...(live
        ? currentDocFile(editor)
        : {
            version: 1,
            title: rec.title,
            lang: ds.lang,
            theme: rec.theme,
            tiptapDoc: tabDocJSON(rec) ?? { type: 'doc', content: [{ type: 'paragraph' }] }
          }),
      docId
    })
    store().setSaving(true)
    // A path just picked: the dialog already confirmed replacing the file.
    const ok = await writeDocumentFile(path, html, pick).finally(() => store().setSaving(false))
    if (!ok) return false
  } catch (e) {
    window.api.logError(e instanceof Error ? (e.stack ?? e.message) : String(e))
    await alertFailure(d.saveFailed, undefined, d.saveFailedHint)
    return false
  }

  let clean: boolean
  if (isActive()) {
    const now = useDocumentStore.getState()
    clean = editor.state.doc === written.doc && now.title === written.title && now.theme === written.theme
    now.setFilePath(path)
    if (clean) now.markClean()
    store().update(id, { filePath: path, docId, dirty: !clean })
  } else {
    const now = store().tabs.find((t) => t.id === id)
    clean = !!now && (now.state?.doc ?? now.doc) === written.doc && now.title === written.title && now.theme === written.theme
    store().update(id, { filePath: path, docId, dirty: !clean })
  }
  // Saved over a file another tab had open: that tab no longer owns it.
  for (const t of store().tabs) {
    if (t.id !== id && t.filePath === path) store().update(t.id, { filePath: null, dirty: true })
  }
  if (clean) dropRecovery(id)
  return true
}

/**
 * Save every dirty tab (used before closing the window). Untitled tabs are
 * shown first so the Save As dialog has context. @returns true only if
 * nothing unsaved is left.
 */
export async function saveAllTabs(editor: Editor): Promise<boolean> {
  snapshotActive(editor)
  for (const { id } of [...useTabsStore.getState().tabs]) {
    const { tabs, activeId } = useTabsStore.getState()
    const tab = tabs.find((t) => t.id === id)
    if (!tab || !(id === activeId ? useDocumentStore.getState().dirty : tab.dirty)) continue
    if (!tab.filePath) activateTab(editor, id)
    if (!(await saveTab(editor, id))) return false
  }
  return !anyTabDirty()
}

/** Replace the active document's content (one undoable step) with another
 *  state of it. @returns false if this version can't show that content. */
export function replaceContent(editor: Editor, file: DocFile): boolean {
  const doc = parseDoc(editor, file.tiptapDoc)
  if (!doc) return false
  const ds = useDocumentStore.getState()
  ds.setTitle(file.title ?? '')
  // Exactly as stored: saving the result must count as the same content.
  ds.setTheme({ ...defaultTheme, ...file.theme })
  // Its own undo step, not joined to typing just before it.
  editor.view.dispatch(closeHistory(editor.state.tr).replaceWith(0, editor.state.doc.content.size, doc.content))
  return true
}

/** Switch to the next / previous tab (wraps around). */
export function cycleTab(editor: Editor, step: 1 | -1): void {
  const { tabs, activeId } = useTabsStore.getState()
  const i = tabs.findIndex((t) => t.id === activeId)
  if (tabs.length > 1) activateTab(editor, tabs[(i + step + tabs.length) % tabs.length].id)
}

/** On startup: if recovery snapshots exist, optionally restore them as tabs. */
export async function maybeRestoreRecovery(editor: Editor): Promise<void> {
  const raw = await window.api.recoveryList()
  if (raw.length === 0) return
  const d = dict()
  const parsed = raw.map(({ json, images }) => {
    try {
      return unpackImages(safeJsonParse(json) as RecoveryDoc, images)
    } catch {
      return null
    }
  })
  // Snapshots this version can't read are left on disk untouched.
  const docs = parsed.filter((r): r is RecoveryDoc => !!r?.id && (!r.tiptapDoc || !!parseDoc(editor, r.tiptapDoc)))
  if (docs.length === 0) return
  const names = docs.map((r) => `· ${r.title || d.untitled}`).join('\n')
  const choice = await askChoice({
    title: d.recoverTitle,
    message: `${d.recoverMessage}\n\n${names}`,
    buttons: [
      { value: 'restore', label: d.recoverRestore, kind: 'primary' },
      { value: 'discard', label: d.recoverDiscard, kind: 'danger' }
    ]
  })
  // Esc keeps the snapshots: they are offered again next time.
  if (choice === 'discard') docs.forEach((r) => dropRecovery(r.id))
  if (choice !== 'restore') return
  const tabs: TabRecord[] = docs.map((d) => ({
    id: d.id,
    filePath: d.filePath,
    docId: d.docId ?? null,
    title: d.title,
    theme: { ...defaultTheme, ...d.theme },
    dirty: true,
    doc: d.tiptapDoc,
    state: null,
    scrollTop: 0
  }))
  useTabsStore.getState().setAll(tabs, tabs[0].id)
  loadRecord(editor, tabs[0])
}
