import { create } from 'zustand'
import type { Editor } from '@tiptap/react'
import type { DocFile, ProjectInfo, VersionInfo } from '@shared/types'
import { useDocumentStore } from './documentStore'
import { useTabsStore } from './tabsStore'
import { openTab, replaceContent, saveTab } from './tabsActions'
import { alertFailure, dict } from './fileActions'
import { diffDocs } from '../diff/diffDocs'
import { summarize } from '../diff/summarize'
import { addRevision, revisionTable, withoutRevisionTable } from '../editor/revisionTable'
import { askChoice, askFields, showAlert } from '../ui/dialogs'

interface ProjectStore {
  project: ProjectInfo | null
  /** Versions of the document in the active tab, newest first. */
  versions: VersionInfo[]
  setProject: (project: ProjectInfo | null) => void
}

export const useProjectStore = create<ProjectStore>((set) => ({
  project: null,
  versions: [],
  setProject: (project) => set({ project })
}))

/** The file and id of the active tab, if it is in the open project. */
function activeDoc(): { path: string; docId: string | null } | null {
  const path = useDocumentStore.getState().filePath
  const { project } = useProjectStore.getState()
  if (!path || !project || !/[\\/]/.test(path[project.root.length] ?? '') || !path.startsWith(project.root)) return null
  const { tabs, activeId } = useTabsStore.getState()
  return { path, docId: tabs.find((t) => t.id === activeId)?.docId ?? null }
}
export const inProject = (): boolean => activeDoc() !== null

export async function refreshVersions(): Promise<void> {
  const doc = activeDoc()
  const versions = doc?.docId ? await window.api.versionList(doc.path, doc.docId) : []
  // The user may have switched tabs meanwhile.
  if (activeDoc()?.path === doc?.path) useProjectStore.setState({ versions })
}

export async function refreshProject(): Promise<void> {
  useProjectStore.setState({ project: await window.api.projectCurrent() })
  await refreshVersions()
}

/** Pick a project folder. @returns true if one is open now. */
export async function chooseProject(): Promise<boolean> {
  const project = await window.api.projectChoose()
  if (!project) return false
  useProjectStore.setState({ project })
  await refreshVersions()
  return true
}

export async function switchProject(path: string): Promise<void> {
  const project = await window.api.projectOpen(path)
  const d = dict()
  if (!project) return showAlert({ title: d.projectMissing, message: path, ok: d.ok })
  useProjectStore.setState({ project })
  await refreshVersions()
}

export async function closeProject(): Promise<void> {
  await window.api.projectClose()
  useProjectStore.setState({ project: null, versions: [] })
}

export async function openProjectDoc(editor: Editor, path: string): Promise<void> {
  await openTab(editor, await window.api.projectOpenDoc(path))
}

/** "v1.2" → "v1.3"; anything without a number starts at v1.0. */
export function nextLabel(last: string | null | undefined): string {
  const m = /^(.*?)(\d+)\.(\d+)$/.exec(last ?? '')
  return m ? `${m[1]}${m[2]}.${Number(m[3]) + 1}` : 'v1.0'
}

/** What changed since the last named version, in one line. */
async function changesSince(editor: Editor, v: VersionInfo | undefined): Promise<string> {
  const doc = activeDoc()
  const file = v && doc?.docId ? await window.api.versionRead(doc.docId, v.id) : null
  if (!file) return ''
  const sections = diffDocs(withoutRevisionTable(file.tiptapDoc), withoutRevisionTable(editor.getJSON()))
  return summarize(sections, useDocumentStore.getState().lang)
}

/** Save the document and name that state as a version. */
export async function makeVersion(editor: Editor): Promise<void> {
  const d = dict()
  const { versions } = useProjectStore.getState()
  const used = new Set(versions.map((v) => v.label))
  const id = useTabsStore.getState().activeId
  const last = versions.find((v) => v.named)
  const suggested = nextLabel(last?.label)
  const changes = await changesSince(editor, last)
  if (useTabsStore.getState().activeId !== id) return
  const revisions = revisionTable(editor.state.doc, suggested)
  const answer = await askFields({
    title: d.versionMake,
    label: d.versionLabel,
    initial: suggested,
    second: { label: d.versionNote, placeholder: d.versionNoteHint, initial: changes },
    check: revisions ? { label: d.versionAddRevision, initial: !revisions.listed } : undefined,
    ok: d.versionMakeOk,
    cancel: d.cancel,
    validate: (v) => (!v.trim() ? d.versionLabelEmpty : used.has(v.trim()) ? d.versionLabelUsed : null)
  })
  if (!answer || useTabsStore.getState().activeId !== id) return
  if (answer.checked) addRevision(editor, answer.value.trim(), answer.second.trim())
  // The version is what's in the file, so write any changes first. Files from
  // before versions existed also need saving once, to get their id.
  const needsSave = useDocumentStore.getState().dirty || !activeDoc()?.docId
  if (needsSave && !(await saveTab(editor, id))) return
  const doc = activeDoc()
  if (!doc) return
  const error = await window.api.versionName(doc.path, answer.value, answer.second)
  if (error) await alertFailure(d.versionFailed, error)
}

export async function readVersion(v: VersionInfo): Promise<DocFile | null> {
  const doc = activeDoc()
  const file = doc?.docId ? await window.api.versionRead(doc.docId, v.id) : null
  if (!file) await showAlert({ title: dict().versionUnreadable, ok: dict().ok })
  return file
}

/** Bring a version's content back into the editor. What is there now is saved
 *  (and so kept as a version) first; the result is left unsaved for review. */
export async function restoreVersion(editor: Editor, v: VersionInfo, name: string): Promise<boolean> {
  const d = dict()
  const id = useTabsStore.getState().activeId
  const dirty = useDocumentStore.getState().dirty
  const choice = await askChoice({
    title: d.versionRestoreTitle.replace('{name}', name),
    message: dirty ? d.versionRestoreDirty : d.versionRestoreMessage,
    buttons: [
      { value: 'restore', label: d.versionRestore, kind: 'primary' },
      { value: 'cancel', label: d.cancel }
    ]
  })
  if (choice !== 'restore' || useTabsStore.getState().activeId !== id) return false
  if (dirty && !(await saveTab(editor, id))) return false
  const file = await readVersion(v)
  if (!file || useTabsStore.getState().activeId !== id) return false
  if (replaceContent(editor, file)) return true
  await showAlert({ title: d.versionUnreadable, message: d.newerFile, ok: d.ok })
  return false
}

export async function deleteVersion(v: VersionInfo, name: string): Promise<void> {
  const d = dict()
  const doc = activeDoc()
  if (!doc?.docId) return
  const choice = await askChoice({
    title: d.versionDeleteTitle.replace('{name}', name),
    message: d.versionDeleteMessage,
    buttons: [
      { value: 'cancel', label: d.cancel },
      { value: 'delete', label: d.versionDelete, kind: 'danger' }
    ]
  })
  if (choice === 'delete' && !(await window.api.versionDelete(doc.docId, v.id))) {
    await alertFailure(d.versionDeleteFailed, undefined)
  }
}
