import { app, BrowserWindow } from 'electron'
import { createHash, randomBytes, randomUUID } from 'crypto'
import { execFile } from 'child_process'
import { promises as fs } from 'fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'path'
import { promisify } from 'util'
import { gunzip, gzip } from 'zlib'
import { IPC, type DocFile, type ProjectDoc, type ProjectInfo, type VersionInfo } from '../shared/types'
import { collectDocImages, packImages, readPayload, unpackImages } from '../shared/fileFormat'
import { atomicWrite } from './atomicWrite'
import { logError } from './log'
import { getSettings, updateSettings } from './settings'

// ---------------------------------------------------------------------------
// Projects and document versions.
//
// A project is an ordinary folder. Its documents' versions live beside them in
// a hidden ".docdev" folder, never inside the shared .html files:
//
//   .docdev/project.json                         { format }
//   .docdev/images/<sha256>.<ext>                pictures, each stored once
//   .docdev/history/<docId>/doc.json             { path } where the file was last
//   .docdev/history/<docId>/versions/<id>.json   one per version (VersionMeta)
//   .docdev/history/<docId>/contents/<sha>.json.gz   the document at that point
//
// Version ids start with the time, so a plain listing is in order, and end in
// "n" (named by the user) or "a" (kept automatically on save). Contents and
// pictures are named by their hash and written before the version that needs
// them, so an interrupted write never leaves a version that can't be opened.
// ---------------------------------------------------------------------------

const FORMAT = 1
const STORE = '.docdev'
const MAX_DOCS = 500
const MAX_DEPTH = 4
/** Automatic versions older than this are thinned to the last one per day. */
const KEEP_ALL_MS = 7 * 24 * 3600 * 1000

const zip = promisify(gzip)
const unzip = promisify(gunzip)
const DOC_ID = /^[0-9a-f][0-9a-f-]{7,63}$/i
const VERSION_ID = /^\d{17}-[0-9a-f]{6}-[an]$/
const SHA = /^[0-9a-f]{64}$/
const IMAGE_FILE = /^[0-9a-f]{64}\.[a-z0-9]{1,8}$/

interface VersionMeta {
  time: number
  content: string
  images: string[]
  title: string
  label?: string
  note?: string
}

let root: string | null = null

// All store operations run one after another: saves can come in quick
// succession, and listing must not see a half-finished change.
let queue: Promise<unknown> = Promise.resolve()
function inOrder<T>(op: () => Promise<T>): Promise<T> {
  const run = queue.then(op)
  queue = run.catch(() => {})
  return run
}

const hash = (data: string | Uint8Array): string => createHash('sha256').update(data).digest('hex')
const exists = (p: string): Promise<boolean> => fs.access(p).then(() => true, () => false)
const names = (dir: string): Promise<string[]> => fs.readdir(dir).catch(() => [])
const docDir = (r: string, docId: string): string => join(r, STORE, 'history', docId)
const validId = (id: unknown): id is string => typeof id === 'string' && DOC_ID.test(id)

/** Path relative to the open project, or null if it is outside. */
function inside(path: string): string | null {
  if (!root) return null
  const rel = relative(root, resolve(path))
  return rel && !rel.startsWith('..') && !isAbsolute(rel) && !rel.split(sep).includes(STORE) ? rel : null
}

export function isProjectDocument(path: unknown): path is string {
  return typeof path === 'string' && /\.html?$/i.test(path) && inside(path) !== null
}

export function projectRoot(): string | null {
  return root
}

function changed(error?: string): void {
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send(IPC.projectChanged, error)
}

// ---- the project ------------------------------------------------------------

export async function openProject(path: string): Promise<ProjectInfo | null> {
  const abs = resolve(path)
  const ok = await fs.stat(abs).then((s) => s.isDirectory(), () => false)
  if (!ok) return null
  root = abs
  updateSettings({
    project: abs,
    recentProjects: [abs, ...(getSettings().recentProjects ?? []).filter((p) => p !== abs)].slice(0, 8)
  })
  return projectInfo()
}

export function closeProject(): void {
  root = null
  updateSettings({ project: undefined })
}

/** The open project; on first use, the one that was open last time. */
export async function currentProject(): Promise<ProjectInfo | null> {
  if (root) return projectInfo()
  const last = getSettings().project
  return last ? openProject(last) : null
}

async function projectInfo(): Promise<ProjectInfo | null> {
  if (!root) return null
  const r = root
  const files: string[] = []
  const walk = async (dir: string, depth: number): Promise<void> => {
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true }))) {
      if (files.length >= MAX_DOCS) return
      if (e.name.startsWith('.') || e.name === 'node_modules') continue
      if (e.isFile() && /\.html?$/i.test(e.name)) files.push(join(dir, e.name))
      else if (e.isDirectory() && depth < MAX_DEPTH) await walk(join(dir, e.name), depth + 1)
    }
  }
  await walk(r, 0)
  const docs: ProjectDoc[] = []
  for (const path of files) {
    const head = await readHead(path)
    if (!head) continue
    const own = head.docId && !(await isCopy(path, head.docId)) ? head.docId : null
    const ids = own ? await versionIds(r, own) : []
    const lastNamed = ids.filter((v) => v.endsWith('n')).pop()
    const meta = own && lastNamed ? await readMeta(r, own, lastNamed) : null
    docs.push({
      path,
      folder: dirname(relative(r, path)) === '.' ? '' : dirname(relative(r, path)),
      name: basename(path),
      latest: meta?.label ?? null,
      changedSince: !!lastNamed && ids[ids.length - 1] !== lastNamed
    })
  }
  return { root: r, name: basename(r) || r, docs }
}

/** Cheap look at a file: is it one of ours, and which document is it? */
async function readHead(path: string): Promise<{ docId: string | null } | null> {
  try {
    const fh = await fs.open(path, 'r')
    try {
      const { buffer, bytesRead } = await fh.read(Buffer.alloc(1024), 0, 1024, 0)
      const text = buffer.toString('utf8', 0, bytesRead)
      if (!text.includes('<meta name="generator" content="DocumentDev"')) {
        // Not marked as ours up front: look for the editable data itself.
        return /id=["']docdev-data["']/.test(await fs.readFile(path, 'utf8')) ? { docId: null } : null
      }
      const id = /<meta name="docdev-id" content="([^"]+)"/.exec(text)?.[1]
      return { docId: validId(id) ? id : null }
    } finally {
      await fh.close()
    }
  } catch {
    return null
  }
}

/** A file whose id belongs to another file that is still there is a copy of
 *  it, not the same document renamed. */
async function isCopy(path: string, docId: string): Promise<boolean> {
  if (!root) return false
  const rel = relative(root, resolve(path))
  const known = await fs.readFile(join(docDir(root, docId), 'doc.json'), 'utf8').then(
    (t) => (JSON.parse(t) as { path?: string }).path?.split('/').join(sep),
    () => undefined
  ).catch(() => undefined)
  return !!known && known !== rel && (await exists(join(root, known)))
}

/** The id under which a document should be saved: its own, or a new one for a
 *  new document or a copy. */
export async function claimDocId(path: string, docId: unknown): Promise<string> {
  if (!validId(docId)) return randomUUID()
  return inside(path) && (await isCopy(path, docId)) ? randomUUID() : docId
}

// ---- reading versions ---------------------------------------------------------

async function versionIds(r: string, docId: string): Promise<string[]> {
  return (await names(join(docDir(r, docId), 'versions')))
    .map((n) => n.replace(/\.json$/, ''))
    .filter((n) => VERSION_ID.test(n))
    .sort()
}

async function readMeta(r: string, docId: string, id: string): Promise<VersionMeta | null> {
  try {
    const m = JSON.parse(await fs.readFile(join(docDir(r, docId), 'versions', `${id}.json`), 'utf8')) as VersionMeta
    return SHA.test(m.content) && Array.isArray(m.images) ? m : null
  } catch {
    return null
  }
}

/** Versions of a document in the open project, newest first. */
export function listVersions(path: string, docId: unknown): Promise<VersionInfo[]> {
  return inOrder(async () => {
    if (!root || !validId(docId) || !isProjectDocument(path) || (await isCopy(path, docId))) return []
    const out: VersionInfo[] = []
    for (const id of (await versionIds(root, docId)).reverse()) {
      const m = await readMeta(root, docId, id)
      if (m) out.push({ id, time: m.time, named: id.endsWith('n'), label: m.label ?? null, note: m.note ?? '', title: m.title })
    }
    return out
  })
}

/** The document as it was in a version, pictures included. */
export function readVersion(docId: unknown, id: string): Promise<DocFile | null> {
  return inOrder(async () => {
    if (!root || !validId(docId) || !VERSION_ID.test(id)) return null
    const m = await readMeta(root, docId, id)
    if (!m) return null
    try {
      const packed = JSON.parse(
        (await unzip(await fs.readFile(join(docDir(root, docId), 'contents', `${m.content}.json.gz`)))).toString('utf8')
      ) as DocFile
      const images: string[] = []
      for (const name of m.images) images.push(await readImage(root, name))
      return unpackImages(packed, images)
    } catch (e) {
      logError('version', e)
      return null
    }
  })
}

// ---- pictures -------------------------------------------------------------------

async function storeImage(r: string, uri: string): Promise<string> {
  const m = /^data:image\/([a-z0-9.+-]+);base64,(.*)$/i.exec(uri)
  const bytes = m && Buffer.from(m[2], 'base64')
  // Only if the exact same text comes back out; anything odd is kept as text.
  const exact = !!m && !!bytes && bytes.toString('base64') === m[2] && /^(png|jpeg|gif|webp|bmp)$/.test(m[1])
  const data = exact ? bytes! : Buffer.from(uri)
  const name = `${hash(data)}.${exact ? m![1] : 'txt'}`
  const file = join(r, STORE, 'images', name)
  if (!(await exists(file))) {
    await fs.mkdir(dirname(file), { recursive: true })
    await atomicWrite(file, data)
  }
  return name
}

async function readImage(r: string, name: string): Promise<string> {
  if (!IMAGE_FILE.test(name)) throw new Error('bad picture name')
  const data = await fs.readFile(join(r, STORE, 'images', name))
  const ext = name.split('.')[1]
  return ext === 'txt' ? data.toString('utf8') : `data:image/${ext};base64,${data.toString('base64')}`
}

// ---- writing versions --------------------------------------------------------------

async function prepareStore(r: string): Promise<void> {
  const file = join(r, STORE, 'project.json')
  const text = await fs.readFile(file, 'utf8').catch(() => null)
  if (text !== null) {
    if (!((JSON.parse(text) as { format?: number }).format! <= FORMAT)) {
      throw Object.assign(new Error('version store was written by a newer app'), { code: 'ENEWER' })
    }
    return
  }
  await fs.mkdir(join(r, STORE), { recursive: true })
  await atomicWrite(file, JSON.stringify({ format: FORMAT, app: app.getVersion() }, null, 2))
  // A leading dot hides the folder everywhere but on Windows.
  if (process.platform === 'win32') execFile('attrib', ['+h', join(r, STORE)], () => {})
}

function newId(time: number, named: boolean): string {
  const stamp = new Date(time).toISOString().replace(/\D/g, '').slice(0, 17)
  return `${stamp}-${randomBytes(3).toString('hex')}-${named ? 'n' : 'a'}`
}

/**
 * Keep `html` (a saved document file) as a version. An automatic version is
 * skipped when nothing changed since the last one; a named version takes the
 * place of an automatic one with the same content. @returns false if the file
 * isn't a document of this project. `id` attributes the content to that
 * document whatever id (or none) the file carries.
 */
async function record(
  path: string,
  html: string,
  time: number,
  name?: { label: string; note: string },
  id?: string
): Promise<boolean> {
  const rel = inside(path)
  const read = readPayload(html)
  if (!root || !rel || !read.ok) return false
  const docId = id ?? read.doc.docId
  if (!validId(docId)) return false
  const r = root
  if (await isCopy(path, docId)) return false
  await prepareStore(r)
  const dir = docDir(r, docId)

  const { title, theme, tiptapDoc } = read.doc
  const uris = collectDocImages(read.doc)
  const packed = packImages({ version: 1 as const, title, theme, tiptapDoc }, uris)
  const images: string[] = []
  for (const uri of uris) images.push(await storeImage(r, uri))
  const json = JSON.stringify(packed)
  const content = hash(json + images.join())

  const ids = await versionIds(r, docId)
  const lastId = ids[ids.length - 1]
  const last = lastId ? await readMeta(r, docId, lastId) : null
  await fs.mkdir(join(dir, 'contents'), { recursive: true })
  await fs.mkdir(join(dir, 'versions'), { recursive: true })
  await atomicWrite(join(dir, 'doc.json'), JSON.stringify({ path: rel.split(sep).join('/') }))
  if (!name && last?.content === content) return true

  const file = join(dir, 'contents', `${content}.json.gz`)
  if (!(await exists(file))) await atomicWrite(file, await zip(json))
  // Ids must sort after the last one even if the clock was set back.
  const at = Math.max(time, (last?.time ?? 0) + 1)
  const meta: VersionMeta = { time: at, content, images, title, ...name }
  await atomicWrite(join(dir, 'versions', `${newId(at, !!name)}.json`), JSON.stringify(meta))
  if (name && last?.content === content && lastId.endsWith('a')) {
    await fs.rm(join(dir, 'versions', `${lastId}.json`), { force: true })
  }
  await thin(r, docId)
  return true
}

/** Drop old automatic versions, keeping the last of each day. */
async function thin(r: string, docId: string): Promise<void> {
  const limit = Date.now() - KEEP_ALL_MS
  const days = new Set<string>()
  const drop: string[] = []
  for (const id of (await versionIds(r, docId)).reverse()) {
    if (id.endsWith('n')) continue
    const m = await readMeta(r, docId, id)
    if (!m || m.time > limit) continue
    const day = new Date(m.time).toDateString()
    if (days.has(day)) drop.push(id)
    else days.add(day)
  }
  if (drop.length) await remove(r, docId, drop)
}

/** Delete versions, and whatever content and pictures nothing else uses. */
async function remove(r: string, docId: string, ids: string[]): Promise<void> {
  const dir = docDir(r, docId)
  const gone: VersionMeta[] = []
  for (const id of ids) {
    const m = await readMeta(r, docId, id)
    if (m) gone.push(m)
    await fs.rm(join(dir, 'versions', `${id}.json`), { force: true })
  }
  const contents = new Set<string>()
  for (const id of await versionIds(r, docId)) {
    const m = await readMeta(r, docId, id)
    if (m) contents.add(m.content)
  }
  for (const m of gone) {
    if (!contents.has(m.content)) await fs.rm(join(dir, 'contents', `${m.content}.json.gz`), { force: true })
  }
  const maybe = new Set(gone.flatMap((m) => m.images))
  if (!maybe.size) return
  // Pictures are shared by the whole project.
  for (const other of await names(join(r, STORE, 'history'))) {
    if (!validId(other)) continue
    for (const id of await versionIds(r, other)) (await readMeta(r, other, id))?.images.forEach((n) => maybe.delete(n))
  }
  for (const n of maybe) if (IMAGE_FILE.test(n)) await fs.rm(join(r, STORE, 'images', n), { force: true })
}

/** Called around every save. Before: a document without history yet gets its
 *  state on disk as the first version, so the original is never lost. The same
 *  goes for a file another program changed that is about to be overwritten. */
export function beforeSave(path: string, html: string, overwrite: boolean): Promise<void> {
  if (!isProjectDocument(path)) return Promise.resolve()
  return inOrder(async () => {
    const id = /<meta name="docdev-id" content="([^"]+)"/.exec(html.slice(0, 1024))?.[1]
    if (!root || !validId(id) || (!overwrite && (await versionIds(root, id)).length)) return
    const old = await fs.readFile(path, 'utf8').catch(() => null)
    const read = old === null ? null : readPayload(old)
    if (!old || !read?.ok) return
    // Another document being replaced is not this one's past — but a copy
    // carries the id of the file it was copied from until its first save.
    const was = read.doc.docId
    if (was && was !== id && !(await isCopy(path, was))) return
    const stat = await fs.stat(path)
    await record(path, old, Math.floor(Math.min(stat.mtimeMs, Date.now() - 1)), undefined, id)
  }).catch((e) => logError('version', e))
}

/** After: keep the saved state. Failing to do so must not fail the save, but
 *  the user is told, once per app run. */
let warned = false
export function afterSave(path: string, html: string): void {
  if (!isProjectDocument(path)) return
  void inOrder(() => record(path, html, Date.now())).then(
    () => changed(),
    (e) => {
      logError('version', e)
      changed(warned ? undefined : ((e as NodeJS.ErrnoException).code ?? 'EWRITE'))
      warned = true
    }
  )
}

/** Name the document's saved state as a version. @returns an error code. */
export async function nameVersion(path: string, label: unknown, note: unknown): Promise<string | null> {
  if (!isProjectDocument(path) || typeof label !== 'string' || !label.trim() || typeof note !== 'string') return 'EINVAL'
  try {
    const kept = await inOrder(async () =>
      record(path, await fs.readFile(path, 'utf8'), Date.now(), { label: label.trim().slice(0, 40), note: note.trim().slice(0, 500) })
    )
    changed()
    return kept ? null : 'EINVAL'
  } catch (e) {
    logError('version', e)
    return (e as NodeJS.ErrnoException).code ?? 'EWRITE'
  }
}

/** Delete a version for good, together with any others that hold exactly the
 *  same content — otherwise what was deleted would still be there. */
export async function deleteVersion(docId: unknown, id: string): Promise<boolean> {
  if (!validId(docId) || !VERSION_ID.test(id)) return false
  const done = await inOrder(async () => {
    if (!root) return false
    const target = await readMeta(root, docId, id)
    if (!target) return false
    const same: string[] = []
    for (const v of await versionIds(root, docId)) {
      if ((await readMeta(root, docId, v))?.content === target.content) same.push(v)
    }
    await remove(root, docId, same)
    return true
  }).catch((e) => {
    logError('version', e)
    return false
  })
  changed()
  return done
}
