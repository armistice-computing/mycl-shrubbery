/**
 * mn-replace-in-graph — the Replace in Graph view, controlled.
 *
 * It shows what the shell gives it (a preview of every match, the person's
 * ticks, the step the replace is at, the result) and reports each act as one
 * `mn-replace-intent` event. It never searches, writes or restores itself.
 * The shell's controller is apps/organism/src/cell/replace-in-graph.ts.
 *
 * Design: graph doc "Find and replace across a graph — the window
 * (2026-11-24)". Exact matches only, in a fixed order, every one shown in its
 * context, and nothing changes until the person confirms.
 */

import { LitElement, css, html, nothing, unsafeCSS, type TemplateResult } from 'lit'
import { customElement, property } from 'lit/decorators.js'
import { repeat } from 'lit/directives/repeat.js'
import { SkinAware } from './skin-aware.js'
import { icon, iconStyles } from './icons.js'
import { midText, midTextStyles } from '@shrubbery/nucleus/mid-text'

export type MnReplaceOption =
  | 'caseSensitive'
  | 'wholeWord'
  | 'regex'
  | 'includeTitles'
  | 'includeComments'
  | 'includeGeist'

export type MnReplaceOptions = Readonly<Record<MnReplaceOption, boolean>>

export type MnReplaceTick = 'all' | 'some' | 'none'

export interface MnReplaceMatch {
  /** Stable within one preview: documentId, blockId and offset. */
  readonly key: string
  readonly blockId: string
  readonly text: string
  /** What the match becomes; absent while the Replace field is empty. */
  readonly replacement?: string | null
  readonly before: string
  readonly after: string
  readonly checked: boolean
  /** Wires on the match's block, when known: the passage is answered elsewhere. */
  readonly wires?: number | null
}

export interface MnReplaceDocument {
  readonly documentId: string
  readonly title: string
  readonly readOnly: boolean
  /** The notes on a PDF: the passages quote the file, so they stay as the file has them. */
  readonly quotesFile?: boolean
  /** Every match in the document, listed or not. */
  readonly matchCount: number
  readonly tick: MnReplaceTick
  readonly expanded: boolean
  /** When the document was written and last edited, as the person reads dates. */
  readonly created?: string | null
  readonly edited?: string | null
  /** The title's change, when titles are searched and this one matches. */
  readonly titleChange?: { readonly from: string; readonly to: string | null } | null
  readonly matches: readonly MnReplaceMatch[]
}

/** A comment, a memory, a Diary entry or a part of the Song: one row, ticked as a whole. */
export interface MnReplaceItem {
  readonly key: string
  readonly label: string
  readonly detail?: string | null
  readonly before: string
  readonly text: string
  readonly replacement?: string | null
  readonly after: string
  readonly matchCount: number
  readonly checked: boolean
  readonly disabled?: boolean
}

export interface MnReplaceUnreached {
  readonly documentId: string
  readonly title: string
  readonly reason: string
}

export interface MnReplaceResult {
  /** Plain sentences: what changed. */
  readonly summary: readonly string[]
  readonly skipped: readonly { readonly title: string; readonly reason: string }[]
  readonly warnings: readonly string[]
  /** Set when a restore point was made: Undo and Delete are offered. */
  readonly restorePointId?: string | null
  readonly restorePointLabel?: string | null
}

export type MnReplacePhase =
  | 'edit'
  | 'confirm'
  | 'applying'
  | 'done'
  | 'confirm-undo'
  | 'undoing'
  | 'undone'

export interface MnReplaceInGraphModel {
  readonly graphTitle: string
  readonly find: string
  readonly replacement: string
  readonly options: MnReplaceOptions
  readonly status: 'idle' | 'searching' | 'ready' | 'error'
  readonly error?: string | null
  readonly totalMatches: number
  readonly documentsWithMatches: number
  readonly truncated: boolean
  readonly documents: readonly MnReplaceDocument[]
  readonly comments: readonly MnReplaceItem[]
  /** Memories, Diary entries and Song parts, under one switch. */
  readonly geist: readonly MnReplaceItem[]
  /** What the switch does not reach, or why it was left out. */
  readonly geistNote?: string | null
  readonly unreached: readonly MnReplaceUnreached[]
  /** What the ticks choose, for the Replace button. */
  readonly chosen: {
    readonly matches: number
    readonly documents: number
    readonly comments: number
    readonly geist: number
  }
  readonly phase: MnReplacePhase
  readonly makeRestorePoint: boolean
  /** A line while a step runs ("Making a restore point…"). */
  readonly progress?: string | null
  readonly result?: MnReplaceResult | null
  /** Shown after an undo, or when one failed. */
  readonly undoMessage?: string | null
}

export type MnReplaceIntent =
  | { readonly type: 'find'; readonly value: string }
  | { readonly type: 'replacement'; readonly value: string }
  | { readonly type: 'option'; readonly option: MnReplaceOption; readonly value: boolean }
  | { readonly type: 'tick-document'; readonly documentId: string; readonly checked: boolean }
  | { readonly type: 'tick-match'; readonly documentId: string; readonly key: string; readonly checked: boolean }
  | { readonly type: 'tick-comment'; readonly key: string; readonly checked: boolean }
  | { readonly type: 'tick-geist'; readonly key: string; readonly checked: boolean }
  | { readonly type: 'tick-all'; readonly checked: boolean }
  | { readonly type: 'expand'; readonly documentId: string; readonly expanded: boolean }
  | { readonly type: 'open'; readonly documentId: string; readonly blockId: string | null }
  | { readonly type: 'review' }
  | { readonly type: 'restore-point'; readonly checked: boolean }
  | { readonly type: 'confirm' }
  | { readonly type: 'back' }
  | { readonly type: 'undo' }
  | { readonly type: 'confirm-undo' }
  | { readonly type: 'delete-restore-point' }
  | { readonly type: 'new-search' }
  | { readonly type: 'close' }

export const MN_REPLACE_INTENT_EVENT = 'mn-replace-intent'

const OPTION_LABELS: ReadonlyArray<readonly [MnReplaceOption, string, string]> = [
  ['caseSensitive', 'Aa', 'Match case'],
  ['wholeWord', 'ab', 'Whole word'],
  ['regex', '.*', 'Regular expression'],
]

const SCOPE_LABELS: ReadonlyArray<readonly [MnReplaceOption, string]> = [
  ['includeTitles', 'Titles'],
  ['includeComments', 'Comments'],
  ['includeGeist', 'Memories, Diary and Song'],
]

/** Where the old words still are after a replace (Gamma's contract, 11/24–11/26). */
const SURVIVORS = 'Copies of the old words remain in document version history, in restore points made before this one, in the edit journal for about a week, and in the quoted text of comments. The search index catches up within about ten minutes.'

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString()} ${count === 1 ? one : many}`
}

@customElement('mn-replace-in-graph')
export class MnReplaceInGraph extends SkinAware(LitElement) {
  static styles = [midTextStyles, css`
    ${unsafeCSS(iconStyles)}

    :host {
      display: block;
      height: 100%;
      min-width: 0;
      overflow: hidden;
      color: var(--mn-color-text-primary, #111827);
      background: var(--mn-color-surface-base, #fff);
      font-family: var(--mn-font-chrome, system-ui, sans-serif);
      font-size: var(--mn-text-sm, 13px);
    }

    .view {
      display: flex;
      flex-direction: column;
      height: 100%;
      min-width: 0;
    }

    .header {
      display: flex;
      flex-direction: column;
      gap: var(--mn-space-2, 8px);
      padding: var(--mn-space-3, 12px) var(--mn-space-5, 20px);
      border-bottom: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      flex: 0 0 auto;
    }

    .title-row {
      display: flex;
      align-items: center;
      gap: var(--mn-space-3, 12px);
    }

    h1 {
      flex: 1 1 auto;
      margin: 0;
      font-family: var(--mn-font-serif, Georgia, serif);
      font-size: var(--mn-text-xl, 20px);
      font-weight: var(--mn-font-weight-semibold, 600);
    }

    .fields {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: var(--mn-space-2, 8px);
      max-width: 880px;
    }

    input[type='text'] {
      min-width: 0;
      height: var(--mn-control-height, 32px);
      padding: 0 10px;
      border: 1px solid var(--mn-color-border-default, #d1d5db);
      border-radius: var(--mn-radius-control, 6px);
      background: var(--mn-color-surface-raised, #fff);
      color: inherit;
      font: inherit;
      box-sizing: border-box;
    }

    input[type='text'][aria-invalid='true'] {
      border-color: var(--mn-color-border-danger, #dc2626);
    }

    .toggles,
    .scopes {
      display: flex;
      gap: 4px;
      align-items: center;
    }

    .toggle {
      min-width: 32px;
      height: var(--mn-control-height, 32px);
      padding: 0 8px;
      border: 1px solid var(--mn-color-border-default, #d1d5db);
      border-radius: var(--mn-radius-control, 6px);
      background: transparent;
      color: var(--mn-color-text-secondary, #4b5563);
      font: inherit;
      font-family: var(--mn-font-mono, ui-monospace, monospace);
      cursor: pointer;
    }

    .toggle[aria-pressed='true'] {
      background: var(--mn-color-surface-accent, #eef2ff);
      color: var(--mn-color-text-accent, #1d4ed8);
      border-color: currentColor;
    }

    .scopes {
      flex-wrap: wrap;
      gap: var(--mn-space-3, 12px);
      color: var(--mn-color-text-secondary, #4b5563);
    }

    .scopes label {
      display: inline-flex;
      gap: 6px;
      align-items: center;
    }

    .status {
      min-height: 18px;
      color: var(--mn-color-text-secondary, #4b5563);
      font-size: var(--mn-text-xs, 12px);
    }

    .status.error {
      color: var(--mn-color-text-danger, #b91c1c);
    }

    .content {
      flex: 1 1 auto;
      min-height: 0;
      overflow: auto;
      padding: var(--mn-space-4, 16px) var(--mn-space-5, 20px);
    }

    .inner {
      display: flex;
      flex-direction: column;
      gap: var(--mn-space-3, 12px);
      max-width: 880px;
    }

    .group {
      border: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      border-radius: var(--mn-radius-card, 8px);
      overflow: hidden;
    }

    .group-head {
      display: flex;
      align-items: center;
      gap: var(--mn-space-2, 8px);
      padding: 8px 12px;
      background: var(--mn-color-surface-sunken, #f9fafb);
    }

    .expander {
      display: inline-flex;
      padding: 0;
      border: 0;
      background: transparent;
      color: var(--mn-color-text-secondary, #4b5563);
      cursor: pointer;
    }

    .doc-title {
      flex: 1 1 auto;
      min-width: 0;
      overflow: hidden;
      font-weight: var(--mn-font-weight-semibold, 600);
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .dates,
    .count,
    .badge {
      color: var(--mn-color-text-secondary, #4b5563);
      font-size: var(--mn-text-xs, 12px);
      white-space: nowrap;
    }

    .badge {
      padding: 0 6px;
      border-radius: var(--mn-radius-chip, 4px);
      background: var(--mn-color-surface-base, #fff);
    }

    .rows {
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .row {
      display: flex;
      align-items: flex-start;
      gap: var(--mn-space-2, 8px);
      padding: 6px 12px;
      border-top: 1px solid var(--mn-color-border-subtle, #f3f4f6);
    }

    .row input {
      margin-top: 3px;
    }

    .context {
      flex: 1 1 auto;
      min-width: 0;
      padding: 0;
      border: 0;
      background: transparent;
      color: inherit;
      font: inherit;
      font-family: var(--mn-font-serif, Georgia, serif);
      line-height: 1.45;
      text-align: left;
      cursor: pointer;
      overflow-wrap: anywhere;
    }

    .context:hover {
      text-decoration: underline;
      text-decoration-color: var(--mn-color-border-default, #d1d5db);
    }

    .item-label {
      display: block;
      color: var(--mn-color-text-secondary, #4b5563);
      font-family: var(--mn-font-chrome, system-ui, sans-serif);
      font-size: var(--mn-text-xs, 12px);
    }

    del {
      background: var(--mn-color-surface-danger, #fee2e2);
      color: var(--mn-color-text-danger, #991b1b);
    }

    mark {
      background: var(--mn-color-surface-highlight, #fef3c7);
      color: inherit;
    }

    ins {
      background: var(--mn-color-surface-success, #dcfce7);
      color: var(--mn-color-text-success, #166534);
      text-decoration: none;
    }

    .wires {
      flex: 0 0 auto;
      color: var(--mn-color-text-secondary, #4b5563);
      font-size: var(--mn-text-xs, 12px);
      white-space: nowrap;
    }

    h2 {
      margin: var(--mn-space-3, 12px) 0 0;
      font-size: var(--mn-text-sm, 13px);
      font-weight: var(--mn-font-weight-semibold, 600);
    }

    .note {
      margin: 0;
      color: var(--mn-color-text-secondary, #4b5563);
      line-height: 1.5;
    }

    .footer {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--mn-space-3, 12px);
      padding: var(--mn-space-3, 12px) var(--mn-space-5, 20px);
      border-top: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      flex: 0 0 auto;
    }

    .panel {
      display: flex;
      flex-direction: column;
      gap: var(--mn-space-2, 8px);
      max-width: 880px;
      padding: var(--mn-space-4, 16px);
      border: 1px solid var(--mn-color-border-default, #d1d5db);
      border-radius: var(--mn-radius-card, 8px);
      background: var(--mn-color-surface-raised, #fff);
    }

    .panel ul {
      margin: 0;
      padding-left: 18px;
      line-height: 1.5;
    }

    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--mn-space-2, 8px);
    }

    button.primary,
    button.secondary,
    button.danger {
      height: var(--mn-control-height, 32px);
      padding: 0 14px;
      border-radius: var(--mn-radius-control, 6px);
      font: inherit;
      cursor: pointer;
    }

    button.primary {
      border: 1px solid transparent;
      background: var(--mn-color-action-primary-bg, #1d4ed8);
      color: var(--mn-color-action-primary-text, #fff);
    }

    button.secondary {
      border: 1px solid var(--mn-color-border-default, #d1d5db);
      background: transparent;
      color: inherit;
    }

    button.danger {
      border: 1px solid var(--mn-color-border-danger, #dc2626);
      background: transparent;
      color: var(--mn-color-text-danger, #b91c1c);
    }

    button:disabled {
      opacity: 0.5;
      cursor: default;
    }

    .icon-button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: var(--mn-control-height, 32px);
      height: var(--mn-control-height, 32px);
      padding: 0;
      border: 0;
      border-radius: var(--mn-radius-control, 6px);
      background: transparent;
      color: var(--mn-color-text-secondary, #4b5563);
      cursor: pointer;
    }

    .icon-button:hover {
      background: var(--mn-color-surface-hover, #f3f4f6);
    }
  `]

  @property({ attribute: false }) model: MnReplaceInGraphModel | null = null

  connectedCallback(): void {
    super.connectedCallback()
    window.addEventListener('keydown', this.onKeydown)
  }

  disconnectedCallback(): void {
    window.removeEventListener('keydown', this.onKeydown)
    super.disconnectedCallback()
  }

  private emit(intent: MnReplaceIntent): void {
    this.dispatchEvent(new CustomEvent<MnReplaceIntent>(MN_REPLACE_INTENT_EVENT, {
      detail: intent,
      bubbles: true,
      composed: true,
    }))
  }

  /**
   * Escape steps back: from the confirmation to the matches, from the undo
   * question to the result, and otherwise out of the view. Never while a
   * replace or an undo runs.
   */
  private onKeydown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
    // Only a key pressed in this view or on the bare page: a dialog open over
    // the view (⌘K, ⌘O) keeps its own Escape.
    const path = event.composedPath()
    const origin = path[0]
    const fromHere = path.includes(this) || origin === document.body || origin === document.documentElement
    if (!fromHere) return
    const phase = this.model?.phase
    if (!phase || phase === 'applying' || phase === 'undoing') return
    event.preventDefault()
    event.stopPropagation()
    this.emit(phase === 'confirm' || phase === 'confirm-undo' ? { type: 'back' } : { type: 'close' })
  }

  /** Put the cursor in the Find field (the view's shortcut, and ⌘O's button). */
  focusFind(): void {
    void this.updateComplete.then(() => {
      const input = this.renderRoot.querySelector<HTMLInputElement>('input[name="find"]')
      input?.focus()
      input?.select()
    })
  }

  protected render(): TemplateResult {
    const model = this.model
    if (!model) return html``
    const editing = model.phase === 'edit'
    return html`<section class="view" aria-label="Replace in Graph">
      <header class="header">
        <div class="title-row">
          <h1>Replace in ${model.graphTitle}</h1>
          <button class="icon-button" title="Close" aria-label="Close Replace in Graph"
            @click=${() => this.emit({ type: 'close' })}>${icon('x', { size: 16 })}</button>
        </div>
        <div class="fields">
          <input type="text" name="find" placeholder="Find" aria-label="Find"
            .value=${model.find}
            ?disabled=${!editing}
            aria-invalid=${model.status === 'error' ? 'true' : 'false'}
            @input=${(event: Event) => this.emit({ type: 'find', value: (event.target as HTMLInputElement).value })}>
          <div class="toggles">
            ${OPTION_LABELS.map(([option, label, title]) => html`<button class="toggle"
              title=${title} aria-label=${title}
              aria-pressed=${model.options[option] ? 'true' : 'false'}
              ?disabled=${!editing}
              @click=${() => this.emit({ type: 'option', option, value: !model.options[option] })}>${label}</button>`)}
          </div>
          <input type="text" name="replacement" placeholder="Replace with" aria-label="Replace with"
            .value=${model.replacement}
            ?disabled=${!editing}
            @input=${(event: Event) => this.emit({ type: 'replacement', value: (event.target as HTMLInputElement).value })}>
          <div class="scopes">
            ${SCOPE_LABELS.map(([option, label]) => html`<label>
              <input type="checkbox" .checked=${model.options[option]} ?disabled=${!editing}
                @change=${(event: Event) => this.emit({ type: 'option', option, value: (event.target as HTMLInputElement).checked })}>
              ${label}
            </label>`)}
          </div>
        </div>
        ${this.renderStatus(model)}
      </header>
      <div class="content">
        <div class="inner">${this.renderBody(model)}</div>
      </div>
      ${editing ? this.renderFooter(model) : nothing}
    </section>`
  }

  private renderStatus(model: MnReplaceInGraphModel): TemplateResult {
    if (model.status === 'error') return html`<div class="status error" role="alert">${model.error ?? 'The search failed.'}</div>`
    if (model.status === 'searching') return html`<div class="status">Searching…</div>`
    if (model.status === 'idle' || !model.find) return html`<div class="status">Exact matches across the whole graph. Nothing changes until you confirm.</div>`
    const parts = [
      `${plural(model.totalMatches, 'match', 'matches')} in ${plural(model.documentsWithMatches, 'document')}`,
    ]
    if (model.comments.length) parts.push(plural(model.comments.length, 'comment'))
    if (model.geist.length) parts.push(`${plural(model.geist.length, 'item')} in memories, Diary and Song`)
    return html`<div class="status">${parts.join(' · ')}${model.truncated
      ? ' · Only the first matches are listed. Documents past them are left alone; narrow the search to reach them.'
      : ''}</div>`
  }

  private renderBody(model: MnReplaceInGraphModel): unknown {
    if (model.phase === 'confirm') return this.renderConfirm(model)
    if (model.phase === 'applying' || model.phase === 'undoing') {
      return html`<div class="panel" role="status"><p class="note">${model.progress ?? 'Working…'}</p></div>`
    }
    if (model.phase === 'done' || model.phase === 'confirm-undo' || model.phase === 'undone') return this.renderResult(model)
    const empty = model.status === 'ready' && model.documents.length === 0
      && model.comments.length === 0 && model.geist.length === 0
    return html`
      ${empty ? html`<p class="note">No matches.</p>` : nothing}
      ${repeat(model.documents, document => document.documentId, document => this.renderDocument(document))}
      ${this.renderItems('Comments', model.comments, 'tick-comment')}
      ${model.options.includeGeist ? html`
        ${this.renderItems('Memories, Diary and Song', model.geist, 'tick-geist')}
        ${model.geistNote ? html`<p class="note">${model.geistNote}</p>` : nothing}
      ` : nothing}
      ${model.unreached.length ? html`
        <h2>Not searched</h2>
        <ul class="note">${model.unreached.map(entry => html`<li>${entry.title}: ${entry.reason}</li>`)}</ul>
      ` : nothing}
    `
  }

  private renderDocument(document: MnReplaceDocument): TemplateResult {
    const dates = [document.created ? `written ${document.created}` : '', document.edited ? `edited ${document.edited}` : '']
      .filter(Boolean).join(', ')
    return html`<section class="group" data-document-id=${document.documentId}>
      <div class="group-head">
        <input type="checkbox" aria-label=${`Replace in ${document.title}`}
          .checked=${document.tick === 'all'}
          .indeterminate=${document.tick === 'some'}
          ?disabled=${document.readOnly}
          @change=${(event: Event) => this.emit({ type: 'tick-document', documentId: document.documentId, checked: (event.target as HTMLInputElement).checked })}>
        <button class="expander" aria-expanded=${document.expanded ? 'true' : 'false'}
          aria-label=${document.expanded ? 'Hide matches' : 'Show matches'}
          @click=${() => this.emit({ type: 'expand', documentId: document.documentId, expanded: !document.expanded })}>
          ${icon(document.expanded ? 'chevron-down' : 'chevron-right', { size: 14 })}
        </button>
        <span class="doc-title" title=${document.title}>${midText(document.title)}</span>
        ${document.quotesFile
          ? html`<span class="badge" title="These passages quote a file, which still holds the words.">quotes a file</span>`
          : document.readOnly ? html`<span class="badge">read-only</span>` : nothing}
        ${dates ? html`<span class="dates">${dates}</span>` : nothing}
        <span class="count">${plural(document.matchCount, 'match', 'matches')}</span>
      </div>
      ${document.expanded ? html`<ul class="rows">
        ${document.quotesFile ? html`<li class="row"><span class="note">
          These passages quote a file, which still holds the words, so they stay as they are. Your own notes on it change through Comments.
        </span></li>` : nothing}
        ${document.titleChange ? html`<li class="row">
          <span class="context"><span class="item-label">Title${document.tick === 'all' ? '' : ' (changes only when the whole document is ticked)'}</span>
            <del>${document.titleChange.from}</del>${document.titleChange.to !== null ? html` <ins>${document.titleChange.to}</ins>` : nothing}</span>
        </li>` : nothing}
        ${repeat(document.matches, match => match.key, match => html`<li class="row">
          <input type="checkbox" aria-label="Replace this match" .checked=${match.checked} ?disabled=${document.readOnly}
            @change=${(event: Event) => this.emit({ type: 'tick-match', documentId: document.documentId, key: match.key, checked: (event.target as HTMLInputElement).checked })}>
          <button class="context" title="Open in a note window"
            @click=${() => this.emit({ type: 'open', documentId: document.documentId, blockId: match.blockId })}>
            ${this.renderChange(match)}
          </button>
          ${match.wires ? html`<span class="wires" title="Wires on this passage">${plural(match.wires, 'wire')}</span>` : nothing}
        </li>`)}
        ${document.matches.length < document.matchCount ? html`<li class="row"><span class="note">
          ${plural(document.matchCount - document.matches.length, 'more match', 'more matches')} not listed. Ticking the whole document replaces them too.
        </span></li>` : nothing}
      </ul>` : nothing}
    </section>`
  }

  private renderChange(change: { readonly before: string; readonly text: string; readonly replacement?: string | null; readonly after: string }): TemplateResult {
    const replacing = typeof change.replacement === 'string'
    return html`${change.before}${replacing
      ? html`<del>${change.text}</del><ins>${change.replacement}</ins>`
      : html`<mark>${change.text}</mark>`}${change.after}`
  }

  private renderItems(heading: string, items: readonly MnReplaceItem[], type: 'tick-comment' | 'tick-geist'): unknown {
    if (!items.length) return nothing
    return html`<h2>${heading}</h2>
      <section class="group"><ul class="rows">
        ${repeat(items, item => item.key, item => html`<li class="row">
          <input type="checkbox" aria-label=${`Replace in ${item.label}`} .checked=${item.checked} ?disabled=${item.disabled ?? false}
            @change=${(event: Event) => this.emit({ type, key: item.key, checked: (event.target as HTMLInputElement).checked })}>
          <span class="context">
            <span class="item-label">${item.label}${item.detail ? ` · ${item.detail}` : ''}${item.matchCount > 1 ? ` · ${plural(item.matchCount, 'match', 'matches')}` : ''}</span>
            ${this.renderChange(item)}
          </span>
        </li>`)}
      </ul></section>`
  }

  private renderFooter(model: MnReplaceInGraphModel): TemplateResult {
    const chosen = model.chosen
    const anyChosen = chosen.matches + chosen.comments + chosen.geist > 0
    const ready = model.status === 'ready' && model.replacement !== null
    const parts = [`${plural(chosen.matches, 'match', 'matches')} in ${plural(chosen.documents, 'document')}`]
    if (chosen.comments) parts.push(plural(chosen.comments, 'comment'))
    if (chosen.geist) parts.push(`${plural(chosen.geist, 'item')} in memories, Diary and Song`)
    const listed = model.documents.length + model.comments.length + model.geist.length
    return html`<footer class="footer">
      ${listed ? html`<button class="secondary" @click=${() => this.emit({ type: 'tick-all', checked: !anyChosen })}>
        ${anyChosen ? 'Untick all' : 'Tick all'}</button>` : nothing}
      <span class="status">${model.replacement === '' && anyChosen ? 'The Replace field is empty: the matches will be deleted.' : ''}</span>
      <span style="flex: 1 1 auto"></span>
      <button class="primary" ?disabled=${!ready || !anyChosen} @click=${() => this.emit({ type: 'review' })}>
        Replace ${parts.join(', ')}…
      </button>
    </footer>`
  }

  private renderConfirm(model: MnReplaceInGraphModel): TemplateResult {
    const chosen = model.chosen
    return html`<div class="panel" role="dialog" aria-label="Confirm the replace">
      <p class="note"><strong>Replace “${model.find}” with “${model.replacement}”</strong> in
        ${plural(chosen.matches, 'match', 'matches')} across ${plural(chosen.documents, 'document')}${chosen.comments ? `, ${plural(chosen.comments, 'comment')}` : ''}${chosen.geist ? `, ${plural(chosen.geist, 'item')} in memories, Diary and Song` : ''}.
        Read-only documents are left alone, and a document changed since this preview is skipped.</p>
      <label><input type="checkbox" .checked=${model.makeRestorePoint}
        @change=${(event: Event) => this.emit({ type: 'restore-point', checked: (event.target as HTMLInputElement).checked })}>
        Make a restore point first</label>
      <p class="note">${model.makeRestorePoint
        ? 'You can undo the replace by going back to it. Going back also undoes everything written in the graph after the replace. A restore point keeps the old words, so leave it off for a redaction.'
        : 'No restore point: this replace cannot be undone from Mycl.'}</p>
      <p class="note">${SURVIVORS}</p>
      <div class="actions">
        <button class="primary" @click=${() => this.emit({ type: 'confirm' })}>Replace</button>
        <button class="secondary" @click=${() => this.emit({ type: 'back' })}>Back to the matches</button>
      </div>
    </div>`
  }

  private renderResult(model: MnReplaceInGraphModel): TemplateResult {
    const result = model.result
    return html`<div class="panel" role="status">
      ${result ? html`
        <ul>${result.summary.map(line => html`<li>${line}</li>`)}</ul>
        ${result.skipped.length ? html`<h2>Skipped</h2><ul>${result.skipped.map(entry => html`<li>${entry.title}: ${entry.reason}</li>`)}</ul>` : nothing}
        ${result.warnings.length ? html`<h2>Warnings</h2><ul>${result.warnings.map(line => html`<li>${line}</li>`)}</ul>` : nothing}
        <p class="note">${SURVIVORS}</p>
      ` : nothing}
      ${model.undoMessage ? html`<p class="note"><strong>${model.undoMessage}</strong></p>` : nothing}
      ${model.phase === 'confirm-undo' ? html`
        <p class="note">Go back to ${result?.restorePointLabel ?? 'the restore point'}? This also undoes everything written in the graph since the replace, by anyone.</p>
        <div class="actions">
          <button class="danger" @click=${() => this.emit({ type: 'confirm-undo' })}>Undo the replace</button>
          <button class="secondary" @click=${() => this.emit({ type: 'back' })}>Keep it</button>
        </div>
      ` : html`<div class="actions">
        ${model.phase === 'done' && result?.restorePointId ? html`
          <button class="secondary" @click=${() => this.emit({ type: 'undo' })}>Undo this replace</button>
          <button class="secondary" @click=${() => this.emit({ type: 'delete-restore-point' })}>Delete this restore point</button>
        ` : nothing}
        <button class="primary" @click=${() => this.emit({ type: 'new-search' })}>New search</button>
      </div>`}
    </div>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mn-replace-in-graph': MnReplaceInGraph
  }
}
