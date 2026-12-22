import type { Node as PMNode } from '@tiptap/pm/model'

/**
 * Does an edit from `before` to `after` involve a node of the given type?
 *
 * ProseMirror documents share unchanged nodes, so the top-level blocks an
 * edit touched are found by skipping the identical ones at both ends. This
 * keeps per-keystroke work independent of the document's length.
 */
export function editTouches(before: PMNode, after: PMNode, typeName: string): boolean {
  if (before === after) return false
  let start = 0
  let endA = before.childCount
  let endB = after.childCount
  while (start < endA && start < endB && before.child(start) === after.child(start)) start++
  while (endA > start && endB > start && before.child(endA - 1) === after.child(endB - 1)) {
    endA--
    endB--
  }
  const has = (doc: PMNode, end: number): boolean => {
    for (let i = start; i < end; i++) {
      const block = doc.child(i)
      if (block.type.name === typeName) return true
      let found = false
      block.descendants((n) => {
        if (n.type.name === typeName) found = true
        return !found && !n.isTextblock
      })
      if (found) return true
    }
    return false
  }
  return has(before, endA) || has(after, endB)
}
