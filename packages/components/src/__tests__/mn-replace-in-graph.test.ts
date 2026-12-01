import { afterEach, describe, expect, it } from 'vitest'
import '../mn-replace-in-graph.js'
import type { MnReplaceInGraph, MnReplaceInGraphModel, MnReplaceIntent, MnReplacePhase } from '../mn-replace-in-graph.js'

function model(phase: MnReplacePhase): MnReplaceInGraphModel {
  return {
    graphTitle: 'Home', find: 'old', replacement: 'new',
    options: { caseSensitive: false, wholeWord: false, regex: false, includeTitles: false, includeComments: false, includeGeist: false },
    status: 'ready', totalMatches: 0, documentsWithMatches: 0, truncated: false,
    documents: [], comments: [], geist: [], unreached: [],
    chosen: { matches: 0, documents: 0, comments: 0, geist: 0 },
    phase, makeRestorePoint: true,
  }
}

async function mount(phase: MnReplacePhase): Promise<{ view: MnReplaceInGraph; intents: MnReplaceIntent[] }> {
  const view = document.createElement('mn-replace-in-graph') as MnReplaceInGraph
  view.model = model(phase)
  const intents: MnReplaceIntent[] = []
  view.addEventListener('mn-replace-intent', (event) => { intents.push((event as CustomEvent<MnReplaceIntent>).detail) })
  document.body.append(view)
  await view.updateComplete
  return { view, intents }
}

function escape(target: EventTarget = document.body): void {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true }))
}

describe('mn-replace-in-graph Escape', () => {
  afterEach(() => { document.body.replaceChildren() })

  it('leaves the view from the matches, and steps back from a confirmation', async () => {
    const edit = await mount('edit')
    escape()
    expect(edit.intents).toEqual([{ type: 'close' }])
    edit.view.remove()

    const confirm = await mount('confirm')
    escape()
    expect(confirm.intents).toEqual([{ type: 'back' }])
  })

  it('does nothing while a replace runs, or when a dialog over the view has the key', async () => {
    const running = await mount('applying')
    escape()
    expect(running.intents).toEqual([])
    running.view.remove()

    const { intents } = await mount('edit')
    const dialog = document.body.appendChild(document.createElement('div'))
    escape(dialog)
    expect(intents).toEqual([])
  })
})
