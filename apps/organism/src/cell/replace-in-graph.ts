/**
 * The Replace in Graph view's controller: it searches with the node's
 * `find_replace` tool, keeps the person's ticks, applies what they chose, and
 * goes back to or deletes the replace's restore point.
 *
 * Contract: graph doc "Find and replace across a graph — backend contract
 * (2026-11-24)" (Gamma). Window design: "… — the window (2026-11-24)".
 * The view itself is `mn-replace-in-graph`, which only shows the model.
 */

import type {
  MnReplaceDocument,
  MnReplaceInGraphModel,
  MnReplaceIntent,
  MnReplaceItem,
  MnReplaceMatch,
  MnReplaceOptions,
  MnReplacePhase,
  MnReplaceResult,
  MnReplaceUnreached,
} from '@shrubbery/components'

export interface ReplaceMcp {
  toolsCall(name: string, args: Record<string, unknown>): Promise<unknown>
}

/**
 * A tools/call result's payload: `structuredContent`, or the JSON in its text.
 * A result marked isError throws its text, so a refusal reads as a refusal.
 */
export function toolPayload(result: unknown): unknown {
  const envelope = record(result)
  const content = Array.isArray(envelope.content) ? envelope.content as Array<{ type?: string; text?: string }> : []
  const body = content.filter(part => part?.type === 'text').map(part => part.text ?? '').join('\n').trim()
  if (envelope.isError === true) throw new Error(body || 'The tool refused the request.')
  if (envelope.structuredContent !== undefined) return envelope.structuredContent
  if (!('content' in envelope)) return result
  if (!body) return undefined
  try {
    return JSON.parse(body) as unknown
  } catch {
    return body
  }
}

// ── The tool's answers, as far as the view reads them ──────────────────────

interface ToolMatch {
  readonly offset: number
  readonly length: number
  readonly text: string
  readonly replacement?: string
  readonly before: string
  readonly after: string
}

interface ToolDocument {
  readonly documentId: string
  readonly title: string
  readonly revision: number
  readonly readOnly: boolean
  /**
   * The notes on a PDF (a `pdf-ann-` companion document): its passages quote
   * the file, which still holds the words, so a replace leaves them. Only the
   * person's notes change, as comments (Gamma, 11/28).
   */
  readonly quotesAFile: boolean
  readonly matchCount: number
  readonly blocks: ReadonlyArray<{ readonly blockId: string; readonly matches: readonly ToolMatch[]; readonly wireCount?: number | null }>
}

interface ToolTitle {
  readonly documentId: string
  readonly title: string
  readonly newTitle?: string | null
  readonly readOnly?: boolean
}

interface ToolComment {
  readonly documentId: string
  readonly title: string
  readonly commentId: string
  readonly author?: unknown
  readonly text?: string | null
  readonly readOnly?: boolean
  readonly fields: ReadonlyArray<{ readonly field: string; readonly matches: readonly ToolMatch[] }>
}

/** A memory, a Diary entry or a part of the Song (`extras: true`, whole graph only). */
type ToolGeistItem =
  | {
      readonly kind: 'memory'
      readonly number: number
      readonly archived?: boolean
      readonly rememberer?: string | null
      readonly matches: readonly ToolMatch[]
    }
  | {
      readonly kind: 'diary'
      readonly agent: string
      readonly number: number
      readonly hand?: string | null
      readonly matches: readonly ToolMatch[]
    }
  | {
      readonly kind: 'song'
      /** "" for the shared Song. */
      readonly observer: string
      /** Opaque; sent back as given. It changes when the part's words change. */
      readonly id: string
      readonly part: string
      readonly archived: boolean
      readonly matches: readonly ToolMatch[]
    }

/** A Geist item's key: unique across the three kinds. */
export function geistKey(item: ToolGeistItem): string {
  if (item.kind === 'memory') return `memory\u0000${item.number}`
  if (item.kind === 'diary') return `diary\u0000${item.agent}\u0000${item.number}`
  return `song\u0000${item.observer}\u0000${item.id}`
}

export interface ReplacePreview {
  readonly totalMatches: number
  readonly documentsWithMatches: number
  readonly truncated: boolean
  readonly documents: readonly ToolDocument[]
  readonly titles: readonly ToolTitle[]
  readonly comments: readonly ToolComment[]
  readonly geist: readonly ToolGeistItem[]
  readonly geistNote: string | null
  readonly unreached: readonly MnReplaceUnreached[]
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function list(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : []
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/** The parts of a `find_replace` preview the view uses; unknown fields are ignored. */
export function parsePreview(raw: unknown): ReplacePreview {
  const body = record(raw)
  const match = (value: unknown): ToolMatch => {
    const m = record(value)
    return {
      offset: count(m.offset),
      length: count(m.length),
      text: text(m.text),
      ...(typeof m.replacement === 'string' ? { replacement: m.replacement } : {}),
      before: text(m.before),
      after: text(m.after),
    }
  }
  const geist = record(body.geist)
  // Sentences: what the switch does not change, and files it could not read.
  const notes = [...list(geist.notReached), ...list(geist.unread)].map(text).filter(Boolean)
  const geistNote = typeof geist.skipped === 'string'
    ? geist.skipped
    : notes.length ? notes.join(' ') : null
  return {
    totalMatches: count(body.totalMatches),
    documentsWithMatches: count(body.documentsWithMatches),
    truncated: body.truncated === true,
    documents: list(body.documents).map((value) => {
      const d = record(value)
      return {
        documentId: text(d.documentId),
        title: text(d.title) || text(d.documentId),
        revision: count(d.revision),
        // A quoted passage cannot be ticked, as a read-only one cannot.
        readOnly: d.readOnly === true || d.quotesAFile === true,
        quotesAFile: d.quotesAFile === true,
        matchCount: count(d.matchCount),
        blocks: list(d.blocks).map((block) => {
          const b = record(block)
          return {
            blockId: text(b.blockId),
            matches: list(b.matches).map(match),
            // Wires on the block, if the node reports them (asked of Gamma).
            wireCount: typeof b.wireCount === 'number' ? b.wireCount : null,
          }
        }),
      }
    }),
    titles: list(body.titles).map((value) => {
      const t = record(value)
      return {
        documentId: text(t.documentId),
        title: text(t.title),
        newTitle: typeof t.newTitle === 'string' ? t.newTitle : null,
        readOnly: t.readOnly === true,
      }
    }),
    comments: list(body.comments).map((value) => {
      const c = record(value)
      return {
        documentId: text(c.documentId),
        title: text(c.title),
        commentId: text(c.commentId),
        author: c.author,
        text: typeof c.text === 'string' ? c.text : null,
        readOnly: c.readOnly === true,
        fields: list(c.fields).map((field) => {
          const f = record(field)
          return { field: text(f.field), matches: list(f.matches).map(match) }
        }),
      }
    }),
    geist: [
      ...list(geist.memories).map((value): ToolGeistItem => {
        const m = record(value)
        return {
          kind: 'memory',
          number: count(m.number),
          archived: m.archived === true,
          rememberer: typeof m.rememberer === 'string' ? m.rememberer : null,
          matches: list(m.matches).map(match),
        }
      }),
      ...list(geist.diary).map((value): ToolGeistItem => {
        const d = record(value)
        return {
          kind: 'diary',
          agent: text(d.agent),
          number: count(d.number),
          hand: typeof d.hand === 'string' ? d.hand : null,
          matches: list(d.matches).map(match),
        }
      }),
      ...list(geist.song).map((value): ToolGeistItem => {
        const g = record(value)
        return {
          kind: 'song',
          observer: text(g.observer),
          id: text(g.id),
          part: text(g.part) || 'verse',
          archived: typeof g.archivedAt === 'string' && g.archivedAt !== '',
          matches: list(g.matches).map(match),
        }
      }),
    ],
    geistNote,
    unreached: list(body.unreached).map((value) => {
      const u = record(value)
      return { documentId: text(u.documentId), title: text(u.title) || text(u.documentId), reason: text(u.reason) }
    }),
  }
}

// ── Ticks and the choice they make ─────────────────────────────────────────

/** A match's key within one preview. */
export function matchKey(documentId: string, blockId: string, offset: number): string {
  return `${documentId}\u0000${blockId}\u0000${offset}`
}

/**
 * The person's choice. Everything starts ticked except read-only documents.
 * A document is held whole (`all`), or by the listed matches still ticked.
 */
export interface ReplaceTicks {
  /** Matches unticked, by key. A document with none unticked is chosen whole. */
  readonly untickedMatches: ReadonlySet<string>
  /** Documents unticked whole. */
  readonly untickedDocuments: ReadonlySet<string>
  readonly untickedComments: ReadonlySet<string>
  /** Geist items unticked, by geistKey. */
  readonly untickedGeist: ReadonlySet<string>
}

export const NO_UNTICKS: ReplaceTicks = {
  untickedMatches: new Set(),
  untickedDocuments: new Set(),
  untickedComments: new Set(),
  untickedGeist: new Set(),
}

function commentKey(comment: Pick<ToolComment, 'documentId' | 'commentId'>): string {
  return `${comment.documentId}\u0000${comment.commentId}`
}

function documentMatchKeys(document: ToolDocument): string[] {
  return document.blocks.flatMap(block => block.matches.map(m => matchKey(document.documentId, block.blockId, m.offset)))
}

/** `all`, `some` or `none` for one document under the ticks. */
export function documentTick(document: ToolDocument, ticks: ReplaceTicks): 'all' | 'some' | 'none' {
  if (document.readOnly || ticks.untickedDocuments.has(document.documentId)) return 'none'
  const keys = documentMatchKeys(document)
  const unticked = keys.filter(key => ticks.untickedMatches.has(key)).length
  if (unticked === 0) return 'all'
  return unticked === keys.length ? 'none' : 'some'
}

export interface ReplaceChoice {
  /** Documents chosen whole, with the preview's revision: their title changes too. */
  readonly documents: ReadonlyArray<{ readonly documentId: string; readonly expectedRevision?: number }>
  /** Matches chosen one by one, in documents only partly ticked. */
  readonly matches: ReadonlyArray<{ readonly documentId: string; readonly blockId: string; readonly offset: number; readonly text: string }>
  readonly commentItems: ReadonlyArray<{ readonly documentId: string; readonly commentId: string; readonly text?: string }>
  readonly geistItems: ReadonlyArray<
    | { readonly kind: 'memory'; readonly number: number }
    | { readonly kind: 'diary'; readonly agent: string; readonly number: number }
    | { readonly kind: 'song'; readonly observer: string; readonly id: string }
  >
  /** For the button: matches, documents, comments and Geist items chosen. */
  readonly counts: { readonly matches: number; readonly documents: number; readonly comments: number; readonly geist: number }
}

/**
 * What the ticks choose, in the apply's terms. Every list is always sent, so
 * an empty one changes nothing (the backend reads a named list as the whole
 * choice). A document whose title alone matches is chosen whole, so its
 * title is renamed.
 */
export function buildChoice(preview: ReplacePreview, ticks: ReplaceTicks, options: MnReplaceOptions): ReplaceChoice {
  const documents: Array<{ documentId: string; expectedRevision?: number }> = []
  const matches: Array<{ documentId: string; blockId: string; offset: number; text: string }> = []
  let matchCount = 0
  const chosenDocuments = new Set<string>()
  for (const document of preview.documents) {
    const tick = documentTick(document, ticks)
    if (tick === 'none') continue
    chosenDocuments.add(document.documentId)
    if (tick === 'all') {
      documents.push({ documentId: document.documentId, expectedRevision: document.revision })
      matchCount += document.matchCount
      continue
    }
    for (const block of document.blocks) {
      for (const m of block.matches) {
        if (ticks.untickedMatches.has(matchKey(document.documentId, block.blockId, m.offset))) continue
        matches.push({ documentId: document.documentId, blockId: block.blockId, offset: m.offset, text: m.text })
        matchCount += 1
      }
    }
  }
  if (options.includeTitles) {
    const bodyIds = new Set(preview.documents.map(document => document.documentId))
    for (const title of preview.titles) {
      if (bodyIds.has(title.documentId) || title.readOnly) continue
      if (ticks.untickedDocuments.has(title.documentId)) continue
      // A title-only document: the title row has no revision, and a
      // document named without one is not checked for edits since.
      documents.push({ documentId: title.documentId })
      chosenDocuments.add(title.documentId)
    }
  }
  const commentItems = options.includeComments
    ? preview.comments
      .filter(comment => !comment.readOnly && !ticks.untickedComments.has(commentKey(comment)))
      .map(comment => ({
        documentId: comment.documentId,
        commentId: comment.commentId,
        ...(comment.text !== null && comment.text !== undefined ? { text: comment.text } : {}),
      }))
    : []
  const geistItems = options.includeGeist
    ? preview.geist
      .filter(item => !ticks.untickedGeist.has(geistKey(item)))
      .map(item => item.kind === 'memory'
        ? { kind: 'memory' as const, number: item.number }
        : item.kind === 'diary'
          ? { kind: 'diary' as const, agent: item.agent, number: item.number }
          : { kind: 'song' as const, observer: item.observer, id: item.id })
    : []
  return {
    documents,
    matches,
    commentItems,
    geistItems,
    counts: {
      matches: matchCount,
      documents: chosenDocuments.size,
      comments: commentItems.length,
      geist: geistItems.length,
    },
  }
}

// ── The controller ─────────────────────────────────────────────────────────

export interface DocumentDates {
  readonly created?: string | null
  readonly edited?: string | null
}

export interface ReplaceInGraphControllerOptions {
  readonly mcp: ReplaceMcp
  readonly graphId: string
  readonly graphTitle: string
  readonly onChange: () => void
  /** When a document was written and last edited, already formatted for reading. */
  readonly documentDates?: (documentId: string) => DocumentDates | null
  /** Wires on a block, when the shell knows them. */
  readonly blockWires?: (documentId: string, blockId: string) => number | null
  /** Open a match beside the list (a note window at the block). */
  readonly openMatch: (documentId: string, blockId: string | null) => void
  readonly close: () => void
  /** After a replace or an undo changed the graph. */
  readonly onGraphChanged?: () => void
  readonly debounceMs?: number
  readonly pollIntervalMs?: number
  readonly sleep?: (ms: number) => Promise<void>
  readonly setTimer?: (run: () => void, ms: number) => () => void
}

const DEFAULT_OPTIONS: MnReplaceOptions = {
  caseSensitive: false,
  wholeWord: false,
  regex: false,
  includeTitles: false,
  includeComments: false,
  includeGeist: false,
}

/** How long Undo waits on a restore before it gives up reporting (it keeps running). */
const UNDO_TIMEOUT_MS = 10 * 60 * 1000

export class ReplaceInGraphController {
  private find = ''
  private replacement = ''
  private options: MnReplaceOptions = DEFAULT_OPTIONS
  private status: MnReplaceInGraphModel['status'] = 'idle'
  private error: string | null = null
  private preview: ReplacePreview | null = null
  private ticks: ReplaceTicks = NO_UNTICKS
  private expanded = new Set<string>()
  private phase: MnReplacePhase = 'edit'
  private makeRestorePoint = true
  private progress: string | null = null
  private result: MnReplaceResult | null = null
  private undoMessage: string | null = null
  private request = 0
  private cancelTimer: (() => void) | null = null
  private disposed = false

  constructor(private readonly opts: ReplaceInGraphControllerOptions) {}

  private async call(name: string, args: Record<string, unknown>): Promise<unknown> {
    return toolPayload(await this.opts.mcp.toolsCall(name, args))
  }

  get graphId(): string {
    return this.opts.graphId
  }

  /** Seed the Find field (⌘O's button carries its query over). */
  seed(find: string): void {
    if (!find || find === this.find || this.phase !== 'edit') return
    this.find = find
    this.schedulePreview()
  }

  dispose(): void {
    this.disposed = true
    this.cancelTimer?.()
  }

  model(): MnReplaceInGraphModel {
    const preview = this.preview
    const choice = preview ? buildChoice(preview, this.ticks, this.options) : null
    const titleByDocument = new Map((preview?.titles ?? []).map(title => [title.documentId, title] as const))
    const documents: MnReplaceDocument[] = []
    for (const document of preview?.documents ?? []) {
      const title = this.options.includeTitles ? titleByDocument.get(document.documentId) : undefined
      documents.push(this.documentRow(document, title))
    }
    if (preview && this.options.includeTitles) {
      const bodyIds = new Set(preview.documents.map(document => document.documentId))
      for (const title of preview.titles) {
        if (bodyIds.has(title.documentId)) continue
        documents.push(this.documentRow({
          documentId: title.documentId,
          title: title.title,
          revision: 0,
          readOnly: title.readOnly === true,
          quotesAFile: false,
          matchCount: 0,
          blocks: [],
        }, title))
      }
    }
    return {
      graphTitle: this.opts.graphTitle,
      find: this.find,
      replacement: this.replacement,
      options: this.options,
      status: this.status,
      error: this.error,
      totalMatches: preview?.totalMatches ?? 0,
      documentsWithMatches: preview?.documentsWithMatches ?? 0,
      truncated: preview?.truncated ?? false,
      documents,
      comments: this.options.includeComments ? (preview?.comments ?? []).map(comment => this.commentRow(comment)) : [],
      geist: this.options.includeGeist ? (preview?.geist ?? []).map(item => this.geistRow(item)) : [],
      geistNote: this.options.includeGeist ? preview?.geistNote ?? null : null,
      unreached: preview?.unreached ?? [],
      chosen: choice?.counts ?? { matches: 0, documents: 0, comments: 0, geist: 0 },
      phase: this.phase,
      makeRestorePoint: this.makeRestorePoint,
      progress: this.progress,
      result: this.result,
      undoMessage: this.undoMessage,
    }
  }

  private documentRow(document: ToolDocument, title: ToolTitle | undefined): MnReplaceDocument {
    const dates = this.opts.documentDates?.(document.documentId) ?? null
    const tick = document.blocks.length === 0
      ? (document.readOnly || this.ticks.untickedDocuments.has(document.documentId) ? 'none' : 'all')
      : documentTick(document, this.ticks)
    const matches: MnReplaceMatch[] = document.blocks.flatMap(block => block.matches.map((m) => {
      const key = matchKey(document.documentId, block.blockId, m.offset)
      return {
        key,
        blockId: block.blockId,
        text: m.text,
        replacement: m.replacement ?? null,
        before: m.before,
        after: m.after,
        checked: !document.readOnly
          && !this.ticks.untickedDocuments.has(document.documentId)
          && !this.ticks.untickedMatches.has(key),
        wires: block.wireCount ?? this.opts.blockWires?.(document.documentId, block.blockId) ?? null,
      }
    }))
    return {
      documentId: document.documentId,
      title: document.title,
      readOnly: document.readOnly,
      quotesFile: document.quotesAFile,
      matchCount: document.matchCount,
      tick,
      // A short list opens by itself; a long one starts folded.
      expanded: this.expanded.has(document.documentId) !== ((this.preview?.documents.length ?? 0) <= 20),
      created: dates?.created ?? null,
      edited: dates?.edited ?? null,
      titleChange: title ? { from: title.title, to: title.newTitle ?? null } : null,
      matches,
    }
  }

  private commentRow(comment: ToolComment): MnReplaceItem {
    const first = comment.fields.flatMap(field => field.matches)[0]
    const author = typeof comment.author === 'string' ? comment.author : text(record(comment.author).name)
    return {
      key: commentKey(comment),
      label: `Comment in ${comment.title}`,
      detail: author || null,
      before: first?.before ?? '',
      text: first?.text ?? '',
      replacement: first?.replacement ?? null,
      after: first?.after ?? '',
      matchCount: comment.fields.reduce((sum, field) => sum + field.matches.length, 0),
      checked: !comment.readOnly && !this.ticks.untickedComments.has(commentKey(comment)),
      disabled: comment.readOnly === true,
    }
  }

  private geistRow(item: ToolGeistItem): MnReplaceItem {
    const first = item.matches[0]
    const key = geistKey(item)
    const label = item.kind === 'memory'
      ? `Memory ${item.number}`
      : item.kind === 'diary'
        ? `Diary of ${item.agent}, entry ${item.number}`
        : `${item.observer ? `${item.observer}'s Song` : 'The Song'}, ${item.part}`
    const detail = item.kind === 'memory'
      ? [item.rememberer, item.archived ? 'archived' : ''].filter(Boolean).join(', ')
      : item.kind === 'diary'
        ? item.hand ?? ''
        : item.archived ? 'archived' : ''
    return {
      key,
      label,
      detail: detail || null,
      before: first?.before ?? '',
      text: first?.text ?? '',
      replacement: first?.replacement ?? null,
      after: first?.after ?? '',
      matchCount: item.matches.length,
      checked: !this.ticks.untickedGeist.has(key),
    }
  }

  handle(intent: MnReplaceIntent): void {
    switch (intent.type) {
      case 'find':
        this.find = intent.value
        this.schedulePreview()
        break
      case 'replacement':
        this.replacement = intent.value
        this.schedulePreview()
        break
      case 'option':
        this.options = { ...this.options, [intent.option]: intent.value }
        this.schedulePreview(0)
        break
      case 'tick-document':
        this.tickDocument(intent.documentId, intent.checked)
        break
      case 'tick-match':
        this.ticks = { ...this.ticks, untickedMatches: toggled(this.ticks.untickedMatches, intent.key, !intent.checked) }
        if (intent.checked) this.ticks = { ...this.ticks, untickedDocuments: toggled(this.ticks.untickedDocuments, intent.documentId, false) }
        break
      case 'tick-comment':
        this.ticks = { ...this.ticks, untickedComments: toggled(this.ticks.untickedComments, intent.key, !intent.checked) }
        break
      case 'tick-geist':
        this.ticks = { ...this.ticks, untickedGeist: toggled(this.ticks.untickedGeist, intent.key, !intent.checked) }
        break
      case 'tick-all':
        this.tickAll(intent.checked)
        break
      case 'expand':
        this.expanded = toggled(this.expanded, intent.documentId, !this.expanded.has(intent.documentId))
        break
      case 'open':
        this.opts.openMatch(intent.documentId, intent.blockId)
        return
      case 'review':
        if (this.status === 'ready') this.phase = 'confirm'
        break
      case 'restore-point':
        this.makeRestorePoint = intent.checked
        break
      case 'confirm':
        void this.apply()
        return
      case 'back':
        this.phase = this.phase === 'confirm-undo' ? 'done' : 'edit'
        break
      case 'undo':
        if (this.result?.restorePointId) this.phase = 'confirm-undo'
        break
      case 'confirm-undo':
        void this.undo()
        return
      case 'delete-restore-point':
        void this.deleteRestorePoint()
        return
      case 'new-search':
        this.phase = 'edit'
        this.result = null
        this.undoMessage = null
        this.schedulePreview(0)
        break
      case 'close':
        this.opts.close()
        return
    }
    this.changed()
  }

  private changed(): void {
    if (!this.disposed) this.opts.onChange()
  }

  private tickDocument(documentId: string, checked: boolean): void {
    const document = this.preview?.documents.find(entry => entry.documentId === documentId)
    const keys = document ? documentMatchKeys(document) : []
    let untickedMatches = this.ticks.untickedMatches
    for (const key of keys) untickedMatches = toggled(untickedMatches, key, false)
    this.ticks = {
      ...this.ticks,
      untickedMatches,
      untickedDocuments: toggled(this.ticks.untickedDocuments, documentId, !checked),
    }
  }

  private tickAll(checked: boolean): void {
    if (checked) {
      this.ticks = NO_UNTICKS
      return
    }
    const preview = this.preview
    if (!preview) return
    this.ticks = {
      untickedMatches: new Set(),
      untickedDocuments: new Set([
        ...preview.documents.map(document => document.documentId),
        ...preview.titles.map(title => title.documentId),
      ]),
      untickedComments: new Set(preview.comments.map(commentKey)),
      untickedGeist: new Set(preview.geist.map(geistKey)),
    }
  }

  private schedulePreview(delayMs = this.opts.debounceMs ?? 300): void {
    this.cancelTimer?.()
    this.cancelTimer = null
    if (!this.find) {
      this.request += 1
      this.preview = null
      this.status = 'idle'
      this.error = null
      return
    }
    this.status = 'searching'
    const setTimer = this.opts.setTimer ?? ((run, ms) => {
      const timer = setTimeout(run, ms)
      return () => clearTimeout(timer)
    })
    this.cancelTimer = setTimer(() => {
      this.cancelTimer = null
      void this.runPreview()
    }, delayMs)
  }

  private queryArgs(): Record<string, unknown> {
    return {
      graphId: this.opts.graphId,
      find: this.find,
      regex: this.options.regex,
      caseSensitive: this.options.caseSensitive,
      wholeWord: this.options.wholeWord,
      includeTitles: this.options.includeTitles,
      // Sent only when on: a node without stage 2 refuses the names.
      ...(this.options.includeComments ? { comments: true } : {}),
      ...(this.options.includeGeist ? { extras: true } : {}),
    }
  }

  /** Run the search now. A newer search makes an older answer moot. */
  async runPreview(): Promise<void> {
    const request = ++this.request
    // An empty Replace field previews the matches alone; the apply sends ''
    // to delete them.
    const args = { ...this.queryArgs(), ...(this.replacement ? { replacement: this.replacement } : {}) }
    try {
      const raw = await this.call('find_replace', args)
      if (request !== this.request || this.disposed) return
      this.preview = parsePreview(raw)
      // A new answer keeps the person's unticks only where they still apply.
      this.ticks = pruneTicks(this.ticks, this.preview)
      this.status = 'ready'
      this.error = null
    } catch (error) {
      if (request !== this.request || this.disposed) return
      this.preview = null
      this.status = 'error'
      this.error = error instanceof Error ? error.message : String(error)
    }
    this.changed()
  }

  private async apply(): Promise<void> {
    const preview = this.preview
    if (!preview || this.phase !== 'confirm') return
    const choice = buildChoice(preview, this.ticks, this.options)
    this.phase = 'applying'
    this.progress = this.makeRestorePoint ? 'Making a restore point… On a large graph this takes a while.' : 'Replacing…'
    this.changed()
    try {
      const raw = await this.call('find_replace', {
        ...this.queryArgs(),
        replacement: this.replacement,
        apply: true,
        restorePoint: this.makeRestorePoint,
        documents: choice.documents,
        matches: choice.matches,
        ...(this.options.includeComments ? { commentItems: choice.commentItems } : {}),
        ...(this.options.includeGeist ? { geistItems: choice.geistItems } : {}),
      })
      this.result = summarizeApply(raw)
      this.phase = 'done'
      this.opts.onGraphChanged?.()
    } catch (error) {
      this.phase = 'edit'
      this.status = 'error'
      this.error = `The replace did not run: ${error instanceof Error ? error.message : String(error)}`
    }
    this.progress = null
    this.changed()
  }

  private async undo(): Promise<void> {
    const restorePointId = this.result?.restorePointId
    if (!restorePointId) return
    this.phase = 'undoing'
    this.progress = 'Going back to the restore point…'
    this.changed()
    const sleep = this.opts.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)))
    try {
      const started = record(await this.call('restore_to_restore_point', {
        graphId: this.opts.graphId,
        restorePointId,
      }))
      const operationId = text(started.operationId ?? started.operation_id)
      if (!operationId) throw new Error('The restore did not start.')
      const began = Date.now()
      for (;;) {
        const status = record(await this.call('get_restore_operation', {
          graphId: this.opts.graphId,
          operationId,
        }))
        const state = text(status.state).toLowerCase()
        if (state === 'succeeded') break
        if (state === 'failed' || state === 'rolled_back' || state === 'cancelled') {
          throw new Error(restoreFailure(status.error, state))
        }
        if (Date.now() - began > UNDO_TIMEOUT_MS) throw new Error('The restore is still running. Check Settings → History.')
        this.progress = text(status.message) || 'Going back to the restore point…'
        this.changed()
        await sleep(this.opts.pollIntervalMs ?? 1000)
      }
      this.phase = 'undone'
      // The node keeps a backup point from just before the undo
      // ("auto-backup-before-restore/…"), so the undo can be undone too.
      this.undoMessage = 'The replace is undone: the graph is back at the restore point. Mycl kept a backup from just before the undo, in Settings → History, so you can undo the undo; delete it there when you no longer need it.'
      this.opts.onGraphChanged?.()
    } catch (error) {
      this.phase = 'done'
      this.undoMessage = `The undo failed: ${error instanceof Error ? error.message : String(error)}`
    }
    this.progress = null
    this.changed()
  }

  private async deleteRestorePoint(): Promise<void> {
    const restorePointId = this.result?.restorePointId
    if (!restorePointId || !this.result) return
    try {
      await this.call('delete_restore_point', { graphId: this.opts.graphId, restorePointId })
      this.result = { ...this.result, restorePointId: null }
      this.undoMessage = 'The restore point is deleted. This replace can no longer be undone from Mycl.'
    } catch (error) {
      this.undoMessage = `The restore point was not deleted: ${error instanceof Error ? error.message : String(error)}`
    }
    this.changed()
  }
}

/**
 * A failed restore's reason. The node ends a failed restore in state
 * "failed" with `error` a JSON string whose own state is "rolled_back" (the
 * graph was put back) or "failed" (the rollback failed too; the message
 * names the backup point that holds the graph).
 */
export function restoreFailure(error: unknown, state: string): string {
  let detail: Record<string, unknown> = record(error)
  if (typeof error === 'string') {
    try {
      detail = record(JSON.parse(error))
    } catch {
      return error || `The restore ${state.replace('_', ' ')}.`
    }
  }
  const message = text(detail.message) || text(detail.error)
  if (text(detail.state) === 'rolled_back') {
    return `the graph was put back as it was before the undo${message ? ` (${message})` : ''}.`
  }
  return message || `The restore ${state.replace('_', ' ')}.`
}

function toggled<T>(set: ReadonlySet<T>, value: T, present: boolean): Set<T> {
  const next = new Set(set)
  if (present) next.add(value)
  else next.delete(value)
  return next
}

/** Keep only unticks that still name something in the new preview. */
export function pruneTicks(ticks: ReplaceTicks, preview: ReplacePreview): ReplaceTicks {
  const matchKeys = new Set(preview.documents.flatMap(documentMatchKeys))
  const documentIds = new Set([
    ...preview.documents.map(document => document.documentId),
    ...preview.titles.map(title => title.documentId),
  ])
  const commentKeys = new Set(preview.comments.map(commentKey))
  const geistKeys = new Set(preview.geist.map(geistKey))
  return {
    untickedMatches: new Set([...ticks.untickedMatches].filter(key => matchKeys.has(key))),
    untickedDocuments: new Set([...ticks.untickedDocuments].filter(id => documentIds.has(id))),
    untickedComments: new Set([...ticks.untickedComments].filter(key => commentKeys.has(key))),
    untickedGeist: new Set([...ticks.untickedGeist].filter(key => geistKeys.has(key))),
  }
}

/** The apply's answer, as sentences for the result panel. */
export function summarizeApply(raw: unknown): MnReplaceResult {
  const body = record(raw)
  const summary: string[] = []
  const replaced = count(body.replaced)
  const documentsChanged = count(body.documentsChanged)
  summary.push(`Replaced ${replaced.toLocaleString()} ${replaced === 1 ? 'match' : 'matches'} in ${documentsChanged.toLocaleString()} ${documentsChanged === 1 ? 'document' : 'documents'}.`)
  const renamed = list(body.renamed).length
  if (renamed) summary.push(`Renamed ${renamed} ${renamed === 1 ? 'title' : 'titles'}.`)
  const commentsReplaced = count(body.commentsReplaced)
  if (commentsReplaced) summary.push(`Changed ${commentsReplaced} ${commentsReplaced === 1 ? 'match' : 'matches'} in comments.`)
  const geist = record(body.geist)
  const memoriesChanged = count(geist.memoriesChanged)
  if (memoriesChanged) summary.push(`Changed ${memoriesChanged} ${memoriesChanged === 1 ? 'memory' : 'memories'}; each keeps its author and is marked as edited.`)
  const diaryChanged = count(geist.diaryEntriesChanged)
  if (diaryChanged) summary.push(`Changed ${diaryChanged} Diary ${diaryChanged === 1 ? 'entry' : 'entries'}.`)
  const songChanged = count(geist.songPartsChanged)
  if (songChanged) summary.push(`Changed ${songChanged} ${songChanged === 1 ? 'part' : 'parts'} of the Song. Search again before another replace: a changed part has a new id.`)
  const wires = record(body.wirePreviews)
  const wiresChanged = count(wires.wiresChanged)
  if (wiresChanged) summary.push(`Updated the stored previews of ${wiresChanged} ${wiresChanged === 1 ? 'wire' : 'wires'}.`)
  const point = record(body.restorePoint)
  const restorePointId = text(point.restorePointId ?? point.restore_point_id) || null
  if (!restorePointId) summary.push('No restore point was made, so this replace cannot be undone from Mycl.')
  const skipped = list(body.skipped).map((value) => {
    const s = record(value)
    return { title: text(s.title) || text(s.documentId) || 'A document', reason: text(s.reason) }
  })
  const warnings = list(body.warnings).map(text).filter(Boolean)
  return {
    summary,
    skipped,
    warnings,
    restorePointId,
    restorePointLabel: text(point.label) || null,
  }
}
