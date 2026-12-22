import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import { Plugin, type PluginSpec } from '@tiptap/pm/state'
import type { DecorationSet } from '@tiptap/pm/view'
import { editTouches } from '../changedBlocks'

/**
 * Code block with syntax highlighting. The stock plugin searches the whole
 * document for code blocks twice on every keystroke; here edits that don't
 * involve a code block just move the existing highlighting along.
 */
export const FastCodeBlock = CodeBlockLowlight.extend({
  addProseMirrorPlugins() {
    return (this.parent?.() ?? []).map((plugin) => {
      const spec = plugin.spec as PluginSpec<DecorationSet>
      const state = spec.state
      if (!state) return plugin
      return new Plugin<DecorationSet>({
        ...spec,
        // `props` of the original read the state through the original plugin.
        props: {
          ...spec.props,
          decorations(s) {
            return this.getState(s)
          }
        },
        state: {
          ...state,
          apply(tr, value, before, after) {
            if (!tr.docChanged) return value
            if (!editTouches(before.doc, after.doc, 'codeBlock')) return value.map(tr.mapping, tr.doc)
            return state.apply.call(this, tr, value, before, after)
          }
        }
      })
    })
  }
})
