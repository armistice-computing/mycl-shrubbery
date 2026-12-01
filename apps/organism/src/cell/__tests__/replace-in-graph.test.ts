import { describe, expect, it } from 'vitest'
import {
  NO_UNTICKS,
  ReplaceInGraphController,
  buildChoice,
  matchKey,
  parsePreview,
  summarizeApply,
} from '../replace-in-graph.js'

const OPTIONS = {
  caseSensitive: false,
  wholeWord: false,
  regex: false,
  includeTitles: false,
  includeComments: false,
  includeGeist: false,
}

function m(offset: number, text = 'Garden', replacement?: string) {
  return { offset, length: text.length, text, ...(replacement ? { replacement } : {}), before: 'the ', after: ' app' }
}

const RAW_PREVIEW = {
  success: true,
  applied: false,
  totalMatches: 4,
  documentsWithMatches: 3,
  listedMatches: 4,
  truncated: false,
  documents: [
    { documentId: 'a', title: 'Alpha', revision: 7, readOnly: false, matchCount: 2, blocks: [{ blockId: 'b1', matches: [m(0, 'Garden', 'Mycl'), m(20, 'Garden', 'Mycl')] }] },
    { documentId: 'b', title: 'Beta', revision: 3, readOnly: false, matchCount: 1, blocks: [{ blockId: 'b9', matches: [m(4, 'Garden', 'Mycl')] }] },
    { documentId: 'r', title: 'Imported', revision: 1, readOnly: true, matchCount: 1, blocks: [{ blockId: 'x', matches: [m(2)] }] },
  ],
  titles: [
    { documentId: 'a', title: 'Garden notes', newTitle: 'Mycl notes', readOnly: false },
    { documentId: 't', title: 'Garden plan', newTitle: 'Mycl plan', readOnly: false },
  ],
  commentMatches: 1,
  comments: [
    { documentId: 'b', title: 'Beta', commentId: 'c1', author: 'eschaton', text: 'old Garden note', readOnly: false, fields: [{ field: 'text', matches: [m(4)] }] },
  ],
  geist: {
    memoryMatches: 1,
    memories: [{ kind: 'memory', number: 42, rememberer: 'agent:delta', matches: [m(0)] }],
    diaryMatches: 1,
    diary: [{ kind: 'diary', agent: 'delta', number: 43, hand: 'terminal', createdAt: '2026-11-23', matches: [m(3)] }],
    songMatches: 1,
    song: [{ kind: 'song', observer: '', id: 'verse-a1', part: 'verse', createdAt: '2026-11-27', archivedAt: null, matches: [m(9)] }],
    unread: [],
    notReached: ['The Dream Journal is not changed: it is a read-only page of the app.'],
  },
  unreached: [{ documentId: 'z', title: 'Broken', reason: 'could not be read' }],
}

describe('Replace in Graph: the choice', () => {
  it('chooses every writable document whole by default, with its preview revision', () => {
    const preview = parsePreview(RAW_PREVIEW)
    const choice = buildChoice(preview, NO_UNTICKS, OPTIONS)
    expect(choice.documents).toEqual([
      { documentId: 'a', expectedRevision: 7 },
      { documentId: 'b', expectedRevision: 3 },
    ])
    expect(choice.matches).toEqual([])
    expect(choice.counts).toEqual({ matches: 3, documents: 2, comments: 0, geist: 0 })
  })

  it('sends a partly ticked document as its ticked matches, so its title is left alone', () => {
    const preview = parsePreview(RAW_PREVIEW)
    const ticks = { ...NO_UNTICKS, untickedMatches: new Set([matchKey('a', 'b1', 20)]) }
    const choice = buildChoice(preview, ticks, OPTIONS)
    expect(choice.documents).toEqual([{ documentId: 'b', expectedRevision: 3 }])
    expect(choice.matches).toEqual([{ documentId: 'a', blockId: 'b1', offset: 0, text: 'Garden' }])
    expect(choice.counts.matches).toBe(2)
  })

  it('chooses nothing when everything is unticked: every list empty, none left out', () => {
    const preview = parsePreview(RAW_PREVIEW)
    const options = { ...OPTIONS, includeTitles: true, includeComments: true, includeGeist: true }
    const ticks = {
      untickedMatches: new Set<string>(),
      untickedDocuments: new Set(['a', 'b', 't']),
      untickedComments: new Set(['b\u0000c1']),
      untickedGeist: new Set(['memory\u000042', 'diary\u0000delta\u000043', 'song\u0000\u0000verse-a1']),
    }
    const choice = buildChoice(preview, ticks, options)
    expect(choice).toMatchObject({ documents: [], matches: [], commentItems: [], geistItems: [] })
    expect(choice.counts).toEqual({ matches: 0, documents: 0, comments: 0, geist: 0 })
  })

  it('chooses a title-only document whole without a revision, and comments, memories, the Diary and the Song when switched on', () => {
    const preview = parsePreview(RAW_PREVIEW)
    const options = { ...OPTIONS, includeTitles: true, includeComments: true, includeGeist: true }
    const choice = buildChoice(preview, NO_UNTICKS, options)
    expect(choice.documents).toContainEqual({ documentId: 't' })
    expect(choice.commentItems).toEqual([{ documentId: 'b', commentId: 'c1', text: 'old Garden note' }])
    expect(choice.geistItems).toEqual([
      { kind: 'memory', number: 42 },
      { kind: 'diary', agent: 'delta', number: 43 },
      { kind: 'song', observer: '', id: 'verse-a1' },
    ])
    expect(choice.counts).toEqual({ matches: 3, documents: 3, comments: 1, geist: 3 })
  })

  it('reads what the Geist switch does not reach', () => {
    expect(parsePreview(RAW_PREVIEW).geistNote).toBe('The Dream Journal is not changed: it is a read-only page of the app.')
    expect(parsePreview({ geist: { skipped: 'left out of a folder replace' } }).geistNote).toBe('left out of a folder replace')
  })
})

describe('Replace in Graph: the controller', () => {
  function harness(responses: Record<string, (args: Record<string, unknown>) => unknown>) {
    const calls: Array<{ name: string; args: Record<string, unknown> }> = []
    let timer: (() => void) | null = null
    const opened: string[] = []
    const controller = new ReplaceInGraphController({
      mcp: {
        toolsCall: async (name, args) => {
          calls.push({ name, args })
          const respond = responses[name]
          if (!respond) throw new Error(`unexpected ${name}`)
          return respond(args)
        },
      },
      graphId: 'g',
      graphTitle: 'Home',
      onChange: () => undefined,
      openMatch: (documentId, blockId) => { opened.push(`${documentId}#${blockId}`) },
      close: () => undefined,
      setTimer: (run) => { timer = run; return () => { timer = null } },
      sleep: async () => undefined,
      pollIntervalMs: 0,
    })
    const flush = async () => {
      const run = timer
      timer = null
      run?.()
      for (let i = 0; i < 5; i += 1) await Promise.resolve()
    }
    return { controller, calls, flush, opened }
  }

  it('previews after typing settles, without a replacement until one is typed', async () => {
    const { controller, calls, flush } = harness({ find_replace: () => RAW_PREVIEW })
    controller.handle({ type: 'find', value: 'Gar' })
    controller.handle({ type: 'find', value: 'Garden' })
    expect(controller.model().status).toBe('searching')
    await flush()
    expect(calls).toHaveLength(1)
    expect(calls[0]!.args).toMatchObject({ graphId: 'g', find: 'Garden' })
    expect(calls[0]!.args).not.toHaveProperty('comments')
    expect(calls[0]!.args).not.toHaveProperty('extras')
    expect(calls[0]!.args).not.toHaveProperty('replacement')
    expect(controller.model()).toMatchObject({ status: 'ready', totalMatches: 4 })
    expect(controller.model().documents.map(d => [d.documentId, d.tick])).toEqual([['a', 'all'], ['b', 'all'], ['r', 'none']])
  })

  it('applies the choice with the restore point switch, and offers undo and delete after', async () => {
    const applied = {
      success: true, applied: true, replaced: 3, documentsChanged: 2, renamed: [], skipped: [{ documentId: 'r', title: 'Imported', reason: 'read-only' }],
      warnings: [], wirePreviews: { wiresExamined: 5, wiresChanged: 2 }, restorePoint: { restorePointId: 'rp-1', label: 'Before replace' },
    }
    const { controller, calls, flush } = harness({
      find_replace: (args) => (args.apply ? applied : RAW_PREVIEW),
      restore_to_restore_point: () => ({ operationId: 'op-1' }),
      get_restore_operation: () => ({ state: 'succeeded' }),
      delete_restore_point: () => ({ success: true }),
    })
    controller.handle({ type: 'find', value: 'Garden' })
    controller.handle({ type: 'replacement', value: 'Mycl' })
    await flush()
    controller.handle({ type: 'review' })
    expect(controller.model().phase).toBe('confirm')
    controller.handle({ type: 'confirm' })
    for (let i = 0; i < 5; i += 1) await Promise.resolve()
    const apply = calls.find(call => call.args.apply === true)!.args
    expect(apply).toMatchObject({
      replacement: 'Mycl',
      restorePoint: true,
      documents: [{ documentId: 'a', expectedRevision: 7 }, { documentId: 'b', expectedRevision: 3 }],
      matches: [],
    })
    expect(apply).not.toHaveProperty('commentItems')
    const model = controller.model()
    expect(model.phase).toBe('done')
    expect(model.result?.restorePointId).toBe('rp-1')
    expect(model.result?.summary).toContain('Updated the stored previews of 2 wires.')
    expect(model.result?.skipped).toEqual([{ title: 'Imported', reason: 'read-only' }])

    controller.handle({ type: 'undo' })
    expect(controller.model().phase).toBe('confirm-undo')
    controller.handle({ type: 'confirm-undo' })
    for (let i = 0; i < 10; i += 1) await Promise.resolve()
    expect(controller.model().phase).toBe('undone')
    expect(calls.map(call => call.name)).toContain('get_restore_operation')
  })

  it('sends restorePoint false when the person unticks it, and says there is no undo', async () => {
    const { controller, calls, flush } = harness({
      find_replace: (args) => (args.apply
        ? { replaced: 3, documentsChanged: 2, restorePoint: null }
        : RAW_PREVIEW),
    })
    controller.handle({ type: 'find', value: 'Garden' })
    controller.handle({ type: 'replacement', value: '' })
    await flush()
    controller.handle({ type: 'review' })
    controller.handle({ type: 'restore-point', checked: false })
    controller.handle({ type: 'confirm' })
    for (let i = 0; i < 5; i += 1) await Promise.resolve()
    expect(calls.at(-1)!.args).toMatchObject({ apply: true, restorePoint: false, replacement: '' })
    expect(controller.model().result?.restorePointId).toBeNull()
    expect(controller.model().result?.summary).toContain('No restore point was made, so this replace cannot be undone from Mycl.')
  })

  it('opens a match beside the list', async () => {
    const { controller, opened } = harness({})
    controller.handle({ type: 'open', documentId: 'a', blockId: 'b1' })
    expect(opened).toEqual(['a#b1'])
  })
})

describe('summarizeApply', () => {
  it('names memories that keep their author', () => {
    const result = summarizeApply({ replaced: 1, documentsChanged: 1, geist: { memoriesChanged: 2 }, restorePoint: { restorePointId: 'rp' } })
    expect(result.summary).toContain('Changed 2 memories; each keeps its author and is marked as edited.')
    const song = summarizeApply({ geist: { diaryEntriesChanged: 1, songPartsChanged: 2 }, restorePoint: { restorePointId: 'rp' } })
    expect(song.summary).toContain('Changed 1 Diary entry.')
    expect(song.summary.some(line => line.startsWith('Changed 2 parts of the Song.'))).toBe(true)
  })
})

describe('toolPayload', () => {
  it('reads structuredContent or the JSON text, and throws a refusal', async () => {
    const { toolPayload } = await import('../replace-in-graph.js')
    expect(toolPayload({ content: [{ type: 'text', text: '{"a":1}' }], structuredContent: { a: 2 } })).toEqual({ a: 2 })
    expect(toolPayload({ content: [{ type: 'text', text: '{"a":1}' }] })).toEqual({ a: 1 })
    expect(() => toolPayload({ isError: true, content: [{ type: 'text', text: 'regex invalid' }] })).toThrow('regex invalid')
  })
})

describe('restoreFailure', () => {
  it('reads the node JSON error: rolled back, or failed with the backup named', async () => {
    const { restoreFailure } = await import('../replace-in-graph.js')
    expect(restoreFailure(JSON.stringify({ state: 'rolled_back', message: 'disk full' }), 'failed'))
      .toBe('the graph was put back as it was before the undo (disk full).')
    expect(restoreFailure(JSON.stringify({ state: 'failed', message: 'The graph is held in backup point rp-9.' }), 'failed'))
      .toBe('The graph is held in backup point rp-9.')
    expect(restoreFailure('plain words', 'failed')).toBe('plain words')
  })
})

describe('the notes on a PDF', () => {
  it('shows their quoted passages but never chooses them; their notes stay choosable as comments', () => {
    const preview = parsePreview({
      documents: [{ documentId: 'pdf-ann-x', title: 'Notes on a paper', revision: 2, readOnly: false, quotesAFile: true, matchCount: 1, blocks: [{ blockId: 'q', matches: [m(0)] }] }],
      comments: [{ documentId: 'pdf-ann-x', title: 'Notes on a paper', commentId: 'n1', text: 'my Garden note', readOnly: false, fields: [{ field: 'text', matches: [m(3)] }] }],
    })
    expect(preview.documents[0]).toMatchObject({ readOnly: true, quotesAFile: true })
    const choice = buildChoice(preview, NO_UNTICKS, { ...OPTIONS, includeComments: true })
    expect(choice.documents).toEqual([])
    expect(choice.matches).toEqual([])
    expect(choice.commentItems).toEqual([{ documentId: 'pdf-ann-x', commentId: 'n1', text: 'my Garden note' }])
  })
})
