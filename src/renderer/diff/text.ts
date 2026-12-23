import type { JSONContent } from '@tiptap/core'

const INLINE = new Set(['text', 'hardBreak'])

/** Visible text of a node; its paragraphs on separate lines. */
export function plainText(node: JSONContent): string {
  return walk(node, false).trim()
}

/** Like the text, plus what isn't visible as text: pictures, link targets.
 *  Two nodes with the same key have the same content (styling aside). */
export function contentKey(node: JSONContent): string {
  return walk(node, true).trim()
}

function walk(node: JSONContent, deep: boolean): string {
  if (node.type === 'text') {
    const text = (node.text ?? '').replace(/\u00a0/g, ' ')
    const href = deep && node.marks?.find((m) => m.type === 'link')?.attrs?.href
    return href ? `${text}\u0002${href}\u0002` : text
  }
  if (node.type === 'hardBreak') return '\n'
  if (node.type === 'image') return deep ? `\u0003${node.attrs?.src ?? ''}\u0003` : ''
  const parts = (node.content ?? []).map((c) => walk(c, deep))
  const inline = (node.content ?? []).every((c) => INLINE.has(c.type ?? ''))
  return parts.join(inline ? '' : '\n')
}
