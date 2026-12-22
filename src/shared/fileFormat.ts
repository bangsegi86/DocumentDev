import { PAYLOAD_ELEMENT_ID } from './constants'
import type { DocFile } from './types'

/** Newest payload version this app can read. */
const MAX_VERSION = 2

export type PayloadResult =
  | { ok: true; doc: DocFile }
  /** none: not a DocumentDev file · newer: saved by a later app version ·
   *  corrupt: editing data present but unreadable (e.g. truncated). */
  | { ok: false; reason: 'none' | 'newer' | 'corrupt' }

/**
 * Read the embedded DocFile JSON payload of an exported .html string.
 * Version-2 payloads reference images already present in the visible HTML
 * (see packImages); they are resolved back to full data URIs here.
 */
export function readPayload(html: string): PayloadResult {
  const open = new RegExp(`<script[^>]*id=["']${PAYLOAD_ELEMENT_ID}["'][^>]*>`, 'i').exec(html)
  if (!open) return { ok: false, reason: 'none' }
  const start = open.index + open[0].length
  const end = html.indexOf('</script>', start)
  if (end < 0) return { ok: false, reason: 'corrupt' }
  try {
    const parsed = safeJsonParse(html.slice(start, end)) as DocFile
    if (typeof parsed?.version === 'number' && parsed.version > MAX_VERSION) return { ok: false, reason: 'newer' }
    if (!parsed?.tiptapDoc || !parsed.version) return { ok: false, reason: 'corrupt' }
    if (parsed.version === 1) return { ok: true, doc: parsed }
    return { ok: true, doc: unpackImages(parsed, collectDataImages(html.slice(0, open.index))) }
  } catch {
    return { ok: false, reason: 'corrupt' }
  }
}

/** The document inside an exported .html string, or null if there is none. */
export function extractPayload(html: string): DocFile | null {
  const r = readPayload(html)
  return r.ok ? r.doc : null
}

/**
 * JSON.parse that drops `__proto__` / `constructor` / `prototype` keys.
 * Document data comes from files other people send; such keys are the
 * entry point of prototype-pollution style attacks on the editor's attribute
 * handling (e.g. the @tiptap/core mergeAttributes advisory), and are never
 * produced by this app.
 */
export function safeJsonParse(json: string): unknown {
  return JSON.parse(json, (key, value) =>
    key === '__proto__' || key === 'constructor' || key === 'prototype' ? undefined : value
  )
}

// ---- Image de-duplication -------------------------------------------------
// Embedded images are base64 data URIs. They already appear in the visible
// HTML (<img src="data:...">), so instead of storing each one a second time in
// the JSON payload, the payload refers to them as "docdev-img:<n>", where n is
// the index of that URI among the DISTINCT base64 image URIs of the HTML that
// precedes the payload, in document order.

const IMG_REF_PREFIX = 'docdev-img:'
const DATA_IMG_RE = /\bsrc="(data:[a-z0-9.+/-]+;base64,[A-Za-z0-9+/=]+)"/gi

/** Distinct embedded pictures of a document (body and logo). */
export function collectDocImages(doc: Packable): string[] {
  const seen = new Set<string>()
  const visit = (n: JsonNode): void => {
    const src = n.type === 'image' ? n.attrs?.src : undefined
    if (typeof src === 'string' && src.startsWith('data:')) seen.add(src)
    n.content?.forEach(visit)
  }
  if (doc.tiptapDoc) visit(doc.tiptapDoc as JsonNode)
  if (doc.theme?.logoDataUrl) seen.add(doc.theme.logoDataUrl)
  return [...seen]
}

/** Distinct base64 image data URIs in `html`, in order of first appearance. */
export function collectDataImages(html: string): string[] {
  const seen = new Set<string>()
  for (const m of html.matchAll(DATA_IMG_RE)) seen.add(m[1])
  return [...seen]
}

type JsonNode = { type?: string; attrs?: Record<string, unknown>; content?: JsonNode[] }

function mapImageSrcs(node: JsonNode, fn: (src: string) => string): JsonNode {
  const out: JsonNode = { ...node }
  if (node.type === 'image' && typeof node.attrs?.src === 'string') {
    out.attrs = { ...node.attrs, src: fn(node.attrs.src) }
  }
  if (node.content) out.content = node.content.map((c) => mapImageSrcs(c, fn))
  return out
}

/** What the two functions below need of a document (saved file or recovery
 *  snapshot). */
interface Packable {
  version?: DocFile['version']
  theme: DocFile['theme']
  tiptapDoc: DocFile['tiptapDoc'] | null
}

/** Replace image data URIs (doc + logo) that occur in `images` by references.
 *  Returns a version-2 file if anything was replaced, else the file as is. */
export function packImages<T extends Packable>(doc: T, images: string[] | Map<string, number>): T {
  const index = images instanceof Map ? images : new Map(images.map((src, i) => [src, i]))
  if (index.size === 0) return doc
  let used = false
  const ref = (src: string): string => {
    const i = index.get(src)
    if (i === undefined) return src
    used = true
    return IMG_REF_PREFIX + i
  }
  const tiptapDoc = doc.tiptapDoc && (mapImageSrcs(doc.tiptapDoc as JsonNode, ref) as DocFile['tiptapDoc'])
  const logo = doc.theme.logoDataUrl ? ref(doc.theme.logoDataUrl) : doc.theme.logoDataUrl
  if (!used) return doc
  return { ...doc, version: 2, theme: { ...doc.theme, logoDataUrl: logo }, tiptapDoc }
}

/** Inverse of packImages. Unknown references become an empty src. */
export function unpackImages<T extends Packable>(doc: T, images: string[]): T {
  const resolve = (src: string): string =>
    src.startsWith(IMG_REF_PREFIX) ? images[Number(src.slice(IMG_REF_PREFIX.length))] ?? '' : src
  const tiptapDoc = doc.tiptapDoc && (mapImageSrcs(doc.tiptapDoc as JsonNode, resolve) as DocFile['tiptapDoc'])
  const logo = doc.theme?.logoDataUrl ? resolve(doc.theme.logoDataUrl) : doc.theme?.logoDataUrl
  return { ...doc, version: 1, theme: { ...doc.theme, logoDataUrl: logo }, tiptapDoc }
}

/** Encode the payload so its contents can never prematurely close the host <script> tag. */
export function encodePayload(doc: DocFile): string {
  // JSON cannot contain a raw "</script>"; escaping "<" defensively keeps it inert.
  return JSON.stringify(doc).replace(/</g, '\\u003c')
}
