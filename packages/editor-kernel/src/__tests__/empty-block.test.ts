import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { kernelExtensions } from '../index'

const editors: Editor[] = []
afterEach(() => { for (const editor of editors.splice(0)) editor.destroy() })

function mount(): Editor {
  const element = document.createElement('div')
  document.body.appendChild(element)
  const editor = new Editor({ element, extensions: kernelExtensions({}) })
  editors.push(editor)
  editor.commands.setContent('<p data-block-id="block-a">A</p><p data-block-id="block-blank"></p><p data-block-id="block-b">B</p>')
  return editor
}

const empty = (editor: Editor): string[] =>
  Array.from(editor.view.dom.querySelectorAll('[data-block-empty]'))
    .map(element => element.getAttribute('data-block-id') ?? '?')

describe('EmptyBlock', () => {
  it('marks only content-empty paragraphs, not their value widgets', () => {
    const editor = mount()
    expect(empty(editor)).toEqual(['block-blank'])
  })

  it('follows typing and deletion without a host-written attribute', () => {
    const editor = mount()
    editor.commands.insertContentAt(4, 'not empty')
    expect(empty(editor)).toEqual([])
    editor.commands.setContent('<p data-block-id="block-blank"></p><p data-block-id="block-b">B</p>')
    expect(empty(editor)).toEqual(['block-blank'])
  })
})
