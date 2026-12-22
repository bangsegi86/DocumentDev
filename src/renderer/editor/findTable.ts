import type { EditorState } from '@tiptap/pm/state'
import type { Node as PMNode } from '@tiptap/pm/model'

/** The innermost table around the selection. */
export function findTable(state: EditorState): { table: PMNode; pos: number } | null {
  const { $from } = state.selection
  for (let d = $from.depth; d > 0; d--) {
    if ($from.node(d).type.name === 'table') return { table: $from.node(d), pos: $from.before(d) }
  }
  return null
}
