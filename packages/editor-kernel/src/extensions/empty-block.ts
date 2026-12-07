import { Extension } from '@tiptap/core'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

export const emptyBlockKey = new PluginKey('emptyBlock')

export function emptyBlockDecorations(state: EditorState): DecorationSet {
  const decorations: Decoration[] = []
  state.doc.descendants((node, position) => {
    if (node.type.name === 'paragraph' && node.content.size === 0) {
      const id = node.attrs?.['data-block-id']
      if (typeof id === 'string' && id.length > 0) {
        decorations.push(Decoration.node(position, position + node.nodeSize, { 'data-block-empty': '' }))
      }
      return false
    }
    return true
  })
  return DecorationSet.create(state.doc, decorations)
}

export const EmptyBlock = Extension.create({
  name: 'emptyBlock',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: emptyBlockKey,
        props: {
          decorations: emptyBlockDecorations,
        },
      }),
    ]
  },
})

export default EmptyBlock
