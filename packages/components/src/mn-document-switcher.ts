/**
 * mn-document-switcher - controlled global search / command palette.
 *
 * Garden's original switcher owns filesystem-store subscriptions, block search,
 * semantic index setup, command-registry execution, and wire completion. This
 * Shrubbery lift keeps the palette UI and keyboard behavior only: callers provide
 * document/block/action rows and receive composed intents for all host work.
 */

import { LitElement, css, html, nothing, unsafeCSS, type PropertyValues, type TemplateResult } from 'lit'
import { customElement, property, query, state } from 'lit/decorators.js'
import { keyed } from 'lit/directives/keyed.js'
import { repeat } from 'lit/directives/repeat.js'
import type { MenuEntry, MenuSelectDetail } from '@shrubbery/nucleus'
import { SkinAware } from './skin-aware.js'
import { icon, iconStyles } from './icons.js'
import './mn-context-menu.js'
import type { MnContextMenu } from './mn-context-menu.js'
import { midText, midTextStyles } from '@shrubbery/nucleus/mid-text'

export type MnDocumentSwitcherScope = 'all' | 'documents' | 'blocks' | 'graphs' | 'actions'

/** A graph on this computer, for the Graphs tab (found by name, opened by switching). */
export interface MnDocumentSwitcherGraph {
  readonly id: string
  readonly label: string
  readonly disabled?: boolean
}

export interface MnDocumentSwitcherOpenGraphDetail {
  readonly graphId: string
}
export type MnDocumentSwitcherSort = 'smart' | 'exact' | 'alphabetical'
export type MnDocumentSwitcherStatus = 'idle' | 'loading' | 'indexing' | 'wiring' | 'error'
export type MnDocumentSwitcherMatchSource = 'lexical' | 'semantic' | 'both' | 'hybrid' | string

export interface MnDocumentSwitcherDocumentItem {
  readonly kind: 'document'
  readonly id: string
  readonly documentId?: string | null
  readonly graphId?: string | null
  readonly label: string
  readonly path?: string | null
  readonly readOnly?: boolean
  readonly score?: number
  readonly compositeScore?: number
}

export interface MnDocumentSwitcherBlockItem {
  readonly kind: 'block'
  readonly id: string
  readonly documentId: string
  readonly blockId: string
  readonly graphId?: string | null
  readonly label: string
  readonly snippet?: string | null
  readonly path?: string | null
  readonly matchSource?: MnDocumentSwitcherMatchSource | null
  readonly score?: number
  readonly compositeScore?: number
}

export type MnDocumentSwitcherItem = MnDocumentSwitcherDocumentItem | MnDocumentSwitcherBlockItem

export interface MnDocumentSwitcherAction {
  readonly id: string
  readonly label: string
  readonly category?: string | null
  readonly icon?: string | null
  readonly shortcut?: string | null
  readonly disabled?: boolean
}

/** ⌘O's way into Replace in Graph: the query carries over. */
export interface MnDocumentSwitcherReplaceDetail {
  readonly query: string
}

export interface MnDocumentSwitcherQueryDetail {
  readonly query: string
  readonly scope: MnDocumentSwitcherScope
}

export interface MnDocumentSwitcherScopeDetail {
  readonly scope: MnDocumentSwitcherScope
}

export interface MnDocumentSwitcherSortDetail {
  readonly sort: MnDocumentSwitcherSort
}

export interface MnDocumentSwitcherOpenDocumentDetail {
  readonly graphId: string | null
  readonly documentId: string
  readonly item: MnDocumentSwitcherDocumentItem | MnDocumentSwitcherBlockItem
}

export interface MnDocumentSwitcherOpenBlockDetail extends MnDocumentSwitcherOpenDocumentDetail {
  readonly blockId: string
}

export interface MnDocumentSwitcherIntentDetail {
  readonly graphId: string | null
  readonly documentId: string
  readonly item: MnDocumentSwitcherItem
}

export interface MnDocumentSwitcherActionDetail {
  readonly actionId: string
  readonly action: MnDocumentSwitcherAction
}

export interface MnDocumentSwitcherWireTargetDetail {
  readonly graphId: string | null
  readonly documentId: string
  readonly blockId?: string
  readonly item: MnDocumentSwitcherItem
}

function trimmed(value: string | null | undefined): string {
  return (value ?? '').trim()
}

function itemKey(item: MnDocumentSwitcherItem, index: number): string {
  return item.id || `${item.kind}-${index}`
}

/** One row the arrow keys walk in a search scope: a result, or (in All) a graph. */
type SwitcherRow =
  | { readonly type: 'item'; readonly key: string; readonly item: MnDocumentSwitcherItem }
  | { readonly type: 'graph'; readonly key: string; readonly graph: MnDocumentSwitcherGraph }

function badgeFor(item: MnDocumentSwitcherItem): string {
  if (item.kind === 'document') return 'doc'
  const source = trimmed(item.matchSource).toLowerCase()
  if (source === 'both') return 'hybrid'
  if (source === 'semantic' || source === 'hybrid') return source
  return 'block'
}

@customElement('mn-document-switcher')
export class MnDocumentSwitcher extends SkinAware(LitElement) {
  static styles = [midTextStyles, css`
    ${unsafeCSS(iconStyles)}

    :host {
      display: none;
      color: var(--mn-color-text-primary, #111827);
      font-family: var(--mn-font-chrome, system-ui, sans-serif);
      font-size: var(--mn-text-sm, 13px);
    }

    :host([open]) {
      display: block;
    }

    .backdrop {
      position: fixed;
      inset: 0;
      z-index: var(--mn-z-modal-backdrop, 1300);
      /* A veil of the overlay surface, so the window shows through in every
         skin (Eschaton, 12/02: it looked good in Electricity, whose overlay
         is already 90% white; elsewhere the overlay is opaque). */
      background: var(
        --mn-search-backdrop,
        color-mix(in srgb, var(--mn-color-surface-overlay, #ffffff) 82%, transparent)
      );
    }

    .container {
      position: fixed;
      top: 12%;
      left: 50%;
      z-index: var(--mn-z-modal, 1400);
      display: flex;
      width: min(92vw, 740px);
      max-height: min(72vh, 680px);
      min-height: 240px;
      overflow: hidden;
      flex-direction: column;
      border: 1px solid var(--mn-color-border-default, #d1d5db);
      border-radius: var(--mn-radius-surface, 12px);
      background: var(--mn-color-surface-base, #fff);
      box-shadow: var(--mn-shadow-xl, 0 24px 80px rgba(15, 23, 42, 0.24));
      transform: translateX(-50%);
      box-sizing: border-box;
    }

    .input-row {
      display: flex;
      min-height: 58px;
      flex: 0 0 auto;
      align-items: center;
      gap: var(--mn-space-3, 12px);
      padding: 0 var(--mn-space-4, 16px);
      border-bottom: 1px solid var(--mn-color-border-default, #d1d5db);
      box-sizing: border-box;
    }

    .leading-icon {
      display: inline-flex;
      width: 22px;
      flex: 0 0 auto;
      justify-content: center;
      color: var(--mn-color-text-muted, #6b7280);
    }

    .semantic-button,
    .scope-button,
    .sort-button {
      display: inline-flex;
      min-height: 28px;
      align-items: center;
      justify-content: center;
      border: 1px solid var(--mn-color-border-default, #d1d5db);
      border-radius: var(--mn-radius-control, 6px);
      background: var(--mn-color-surface-base, #fff);
      color: var(--mn-color-text-secondary, #374151);
      cursor: pointer;
      font: inherit;
      font-size: var(--mn-text-xs, 12px);
      white-space: nowrap;
      box-sizing: border-box;
    }

    .semantic-button {
      width: 30px;
      padding: 0;
    }

    .scope-button,
    .sort-button {
      padding: 0 9px;
    }

    /* Each tab's own search progress (Eschaton, 12/02): a pulsing magnifier
       while it searches, then a check that gives way to its count. Smaller
       and lighter than the tab's name, so it informs without nagging. */
    .tab-progress {
      display: inline-grid;
      place-items: center;
      min-width: 1.1em;
      margin-left: 5px;
      font-size: 0.84em;
      font-weight: 500;
      font-variant-numeric: tabular-nums;
      opacity: 0.6;
    }

    .tab-progress > * {
      grid-area: 1 / 1;
    }

    .tab-progress.searching .mn-icon {
      animation: tab-search-pulse 1.1s ease-in-out infinite;
    }

    .tab-progress.done .check {
      display: inline-flex;
      opacity: 0;
      animation: tab-check 900ms ease forwards;
    }

    .tab-progress.done .count {
      opacity: 0;
      animation: tab-count-in 280ms ease 620ms forwards;
    }

    @keyframes tab-search-pulse {
      0%, 100% { transform: scale(0.78); opacity: 0.5; }
      50% { transform: scale(1.06); opacity: 1; }
    }

    @keyframes tab-check {
      0% { opacity: 0; transform: scale(0.6); }
      20% { opacity: 1; transform: scale(1); }
      62% { opacity: 1; transform: scale(1); }
      100% { opacity: 0; transform: scale(1); }
    }

    @keyframes tab-count-in {
      to { opacity: 1; }
    }

    @media (prefers-reduced-motion: reduce) {
      .tab-progress.searching .mn-icon { animation: none; opacity: 0.7; }
      .tab-progress.done .check { display: none; }
      .tab-progress.done .count { animation: none; opacity: 1; }
    }

    .semantic-button:hover,
    .scope-button:hover,
    .sort-button:hover {
      background: var(--mn-color-surface-hover, #f3f4f6);
      color: var(--mn-color-text-primary, #111827);
    }

    .semantic-button[aria-pressed='true'],
    .scope-button[data-active='true'],
    .sort-button[data-active='true'] {
      border-color: var(--mn-color-border-accent, #93c5fd);
      background: var(--mn-color-surface-accent, #eff6ff);
      color: var(--mn-color-text-accent, #1d4ed8);
      font-weight: 700;
    }

    .input {
      flex: 1 1 auto;
      min-width: 0;
      border: 0;
      outline: none;
      background: transparent;
      color: var(--mn-color-text-primary, #111827);
      font: inherit;
      font-size: var(--mn-text-md, 15px);
    }

    .input::placeholder {
      color: var(--mn-color-text-tertiary, #9ca3af);
    }

    .controls {
      display: flex;
      min-height: 48px;
      flex: 0 0 auto;
      align-items: center;
      justify-content: space-between;
      gap: var(--mn-space-3, 12px);
      padding: var(--mn-space-2, 8px) var(--mn-space-4, 16px);
      border-bottom: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      background: var(--mn-color-surface-sunken, #f8fafc);
      box-sizing: border-box;
    }

    .scope-group,
    .sort-group {
      display: inline-flex;
      align-items: center;
      gap: var(--mn-space-1, 4px);
    }

    .scope-group[hidden] {
      display: none;
    }

    /* No reserved width: block progress lives on the tabs now, so this
       holds only errors and indexing notes (and the tabs need the room). */
    .status:empty {
      display: none;
    }

    .status {
      min-width: 0;
      color: var(--mn-color-text-tertiary, #6b7280);
      font-size: var(--mn-text-xs, 12px);
      text-align: right;
      white-space: nowrap;
    }

    .status[data-tone='error'] {
      color: var(--mn-color-danger, #dc2626);
    }

    .results {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
    }

    .empty {
      display: grid;
      min-height: 160px;
      align-content: center;
      justify-content: center;
      padding: var(--mn-space-6, 24px);
      color: var(--mn-color-text-tertiary, #6b7280);
      font-size: var(--mn-text-md, 15px);
      text-align: center;
    }

    .row {
      display: flex;
      min-height: 56px;
      align-items: flex-start;
      gap: var(--mn-space-3, 12px);
      padding: 10px 14px;
      border-bottom: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      background: transparent;
      cursor: pointer;
      box-sizing: border-box;
    }

    .row:hover,
    .row[data-selected='true'] {
      background: var(--mn-color-surface-hover, #f3f4f6);
    }

    .row[data-selected='true'] {
      background: var(--mn-color-surface-accent, #eff6ff);
    }

    .row-icon {
      display: inline-flex;
      width: 20px;
      height: 20px;
      flex: 0 0 auto;
      align-items: center;
      justify-content: center;
      margin-top: 1px;
      color: var(--mn-color-text-muted, #6b7280);
    }

    .row-content {
      display: flex;
      min-width: 0;
      flex: 1 1 auto;
      flex-direction: column;
      gap: 2px;
    }

    .row-top {
      display: flex;
      min-width: 0;
      align-items: center;
      gap: var(--mn-space-2, 8px);
    }

    .row-label {
      min-width: 0;
      overflow: hidden;
      color: var(--mn-color-text-primary, #111827);
      font-weight: 650;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .badge {
      display: inline-flex;
      min-height: 20px;
      flex: 0 0 auto;
      align-items: center;
      padding: 0 6px;
      border: 1px solid var(--mn-color-border-default, #d1d5db);
      border-radius: var(--mn-radius-chip, 4px);
      background: var(--mn-color-surface-sunken, #f8fafc);
      color: var(--mn-color-text-tertiary, #6b7280);
      font-size: var(--mn-text-2xs, 11px);
      font-weight: 700;
      text-transform: uppercase;
      white-space: nowrap;
    }

    .badge[data-tone='semantic'] {
      border-color: var(--mn-color-border-accent, #93c5fd);
      background: var(--mn-color-surface-accent, #eff6ff);
      color: var(--mn-color-text-accent, #1d4ed8);
    }

    .row-snippet,
    .row-path {
      min-width: 0;
      overflow: hidden;
      color: var(--mn-color-text-secondary, #4b5563);
      font-size: var(--mn-text-xs, 12px);
      line-height: 1.35;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .row-path {
      color: var(--mn-color-text-tertiary, #6b7280);
    }

    .hint {
      display: flex;
      flex: 0 0 auto;
      flex-wrap: wrap;
      justify-content: center;
      gap: var(--mn-space-4, 16px);
      padding: 9px 16px;
      border-top: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      color: var(--mn-color-text-tertiary, #6b7280);
      font-size: var(--mn-text-xs, 12px);
    }

    kbd {
      display: inline-flex;
      min-height: 18px;
      align-items: center;
      padding: 0 5px;
      border: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      border-radius: var(--mn-radius-chip, 4px);
      background: var(--mn-color-surface-sunken, #f8fafc);
      color: var(--mn-color-text-secondary, #374151);
      font-family: var(--mn-font-mono, ui-monospace, monospace);
      font-size: var(--mn-text-2xs, 11px);
    }

    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }

    @media (max-width: 760px) {
      .container {
        top: 0;
        left: 0;
        width: 100vw;
        max-height: 70vh;
        min-height: 240px;
        border-radius: 0 0 var(--mn-radius-surface, 12px) var(--mn-radius-surface, 12px);
        transform: none;
      }

      .controls {
        align-items: flex-start;
        flex-direction: column;
      }

      .status {
        width: 100%;
        min-width: 0;
        text-align: left;
      }

      .hint {
        display: none;
      }
    }
  `]

  @property({ type: Boolean, reflect: true }) open = false
  @property({ type: String }) query = ''
  @property({ type: String }) scope: MnDocumentSwitcherScope = 'all'
  @property({ type: String }) sort: MnDocumentSwitcherSort = 'smart'
  @property({ type: Boolean, attribute: 'semantic-enabled' }) semanticEnabled = true
  @property({ type: Boolean, attribute: 'wire-mode' }) wireMode = false
  @property({ type: String }) status: MnDocumentSwitcherStatus = 'idle'
  @property({ type: String }) statusText = ''
  @property({ type: String }) graphId = ''
  @property({ type: Number }) selectedIndex = 0

  /**
   * Set by the arrow keys: the next render scrolls the selected row into the
   * list's view. Hover never sets it, so the list does not move under the
   * pointer.
   */
  private _revealSelection = false
  @property({ attribute: false }) items: readonly MnDocumentSwitcherItem[] = []
  @property({ attribute: false }) actions: readonly MnDocumentSwitcherAction[] = []
  /** Every graph on this computer; the Graphs tab filters them by name here. */
  @property({ attribute: false }) graphs: readonly MnDocumentSwitcherGraph[] = []

  @state() private _contextItem: MnDocumentSwitcherItem | null = null

  @query('.input') private inputEl?: HTMLInputElement
  @query('mn-context-menu') private contextMenu?: MnContextMenu

  /** Key of the row selected at the last render, so late results keep it selected. */
  private _selectedRowKey: string | null = null

  protected willUpdate(changed: PropertyValues<this>): void {
    // Block results arrive after the document rows. If the person has not
    // moved or typed since, keep the same row selected wherever it now sits.
    if (
      (changed.has('items') || changed.has('graphs'))
      && !changed.has('selectedIndex')
      && !changed.has('query')
      && !changed.has('scope')
      && this._selectedRowKey
    ) {
      const index = this._itemRows().findIndex(row => row.key === this._selectedRowKey)
      if (index >= 0) this.selectedIndex = index
    }
  }

  protected updated(changed: PropertyValues<this>): void {
    if (this._revealSelection) {
      this._revealSelection = false
      this._scrollSelectedRowIntoView()
    }
    if (changed.has('open') && this.open) {
      void this.updateComplete.then(() => this.inputEl?.focus())
    }
    if (changed.has('items') || changed.has('actions') || changed.has('scope') || changed.has('graphs') || changed.has('query')) {
      this.selectedIndex = this._clampedIndex(this.selectedIndex)
    }
    if (
      this.open
      && this.scope !== 'actions'
      && (
        changed.has('open')
        || changed.has('items')
        || changed.has('selectedIndex')
        || changed.has('scope')
      )
    ) {
      this._intentItem(this._selectedItem())
    }
    this._selectedRowKey = this._itemRows()[this.selectedIndex]?.key ?? null
  }

  private _emit<T>(type: string, detail: T): void {
    this.dispatchEvent(new CustomEvent<T>(type, { detail, bubbles: true, composed: true }))
  }

  private _graphIdFor(item?: MnDocumentSwitcherItem): string | null {
    return trimmed(item?.graphId) || trimmed(this.graphId) || null
  }

  private _visibleActions(): readonly MnDocumentSwitcherAction[] {
    return this.actions.filter((action) => !action.disabled)
  }

  private _visibleGraphs(): readonly MnDocumentSwitcherGraph[] {
    const query = trimmed(this.query).toLowerCase()
    return this.graphs
      .filter(graph => !graph.disabled)
      .filter(graph => !query || graph.label.toLowerCase().includes(query) || graph.id.toLowerCase().includes(query))
      .slice()
      .sort((a, b) => a.label.localeCompare(b.label))
  }

  /**
   * Graphs whose name matches, listed in All between the document and block
   * results (Eschaton, 2026-11-18: "it's called All"). Only once something is
   * typed, so an empty All still opens on recent documents.
   */
  private _allScopeGraphs(): readonly MnDocumentSwitcherGraph[] {
    if (this.scope !== 'all' || !trimmed(this.query)) return []
    return this._visibleGraphs()
  }

  /**
   * The rows of a search scope, in the order shown. In All: documents, then
   * matching graphs, then blocks, so blocks that arrive late land below the
   * rows already on screen.
   */
  private _itemRows(): readonly SwitcherRow[] {
    const rows: SwitcherRow[] = []
    const add = (item: MnDocumentSwitcherItem, index: number) => {
      rows.push({ type: 'item', key: `item:${itemKey(item, index)}`, item })
    }
    if (this.scope !== 'all') {
      this.items.forEach(add)
      return rows
    }
    this.items.forEach((item, index) => { if (item.kind !== 'block') add(item, index) })
    for (const graph of this._allScopeGraphs()) rows.push({ type: 'graph', key: `graph:${graph.id}`, graph })
    this.items.forEach((item, index) => { if (item.kind === 'block') add(item, index) })
    return rows
  }

  private _selectedItem(): MnDocumentSwitcherItem | undefined {
    const row = this._itemRows()[this.selectedIndex]
    return row?.type === 'item' ? row.item : undefined
  }

  private _listLength(): number {
    if (this.scope === 'graphs') return this._visibleGraphs().length
    return this.scope === 'actions' ? this._visibleActions().length : this._itemRows().length
  }

  private _clampedIndex(index: number): number {
    const length = this._listLength()
    if (length <= 0) return 0
    return Math.max(0, Math.min(index, length - 1))
  }

  private _statusText(): string {
    if (this.statusText) return this.statusText
    switch (this.status) {
      case 'loading':
        // The Blocks and All tabs show this themselves now.
        return ''
      case 'indexing':
        return 'Indexing local embeddings...'
      case 'wiring':
        return 'Creating wire...'
      case 'error':
        return 'Search failed'
      default:
        return ''
    }
  }

  private _emptyText(): string {
    if (this.scope === 'actions') return 'No matching actions'
    if (this.scope === 'graphs') return 'No graph has that name'
    if (trimmed(this.query).length < 2 && this.scope !== 'documents') return 'Type at least 2 characters to search blocks'
    return 'No results found'
  }

  private _selectGraph(graph: MnDocumentSwitcherGraph | undefined): void {
    if (!graph || graph.disabled) return
    this._emit<MnDocumentSwitcherOpenGraphDetail>('mn-document-switcher-open-graph', { graphId: graph.id })
    this._close()
  }

  private _close(): void {
    if (this.scope !== 'actions' && this.scope !== 'graphs') this._endIntentItem(this._selectedItem())
    this.open = false
    this._emit('mn-document-switcher-close', {})
  }

  private _queryChanged(event: Event): void {
    this.query = (event.target as HTMLInputElement).value
    this.selectedIndex = 0
    this._emit<MnDocumentSwitcherQueryDetail>('mn-document-switcher-query-change', {
      query: this.query,
      scope: this.scope,
    })
  }

  private _setScope(scope: MnDocumentSwitcherScope): void {
    if (this.scope === scope) return
    this.scope = scope
    this.selectedIndex = 0
    this._emit<MnDocumentSwitcherScopeDetail>('mn-document-switcher-scope-change', { scope })
  }

  private _setSort(sort: MnDocumentSwitcherSort): void {
    if (this.sort === sort) return
    this.sort = sort
    this._emit<MnDocumentSwitcherSortDetail>('mn-document-switcher-sort-change', { sort })
  }

  private _toggleSemantic(): void {
    this.semanticEnabled = !this.semanticEnabled
    this.selectedIndex = 0
    this._emit('mn-document-switcher-semantic-toggle', { enabled: this.semanticEnabled })
  }

  private _selectAction(action: MnDocumentSwitcherAction | undefined): void {
    if (!action || action.disabled) return
    this._emit<MnDocumentSwitcherActionDetail>('mn-document-switcher-run-action', {
      actionId: action.id,
      action,
    })
    this._close()
  }

  private _intentItem(item: MnDocumentSwitcherItem | undefined): void {
    if (!item) return
    this._emit<MnDocumentSwitcherIntentDetail>('mn-document-switcher-document-intent', {
      graphId: this._graphIdFor(item),
      documentId: item.kind === 'document'
        ? trimmed(item.documentId) || item.id
        : item.documentId,
      item,
    })
  }

  private _endIntentItem(item: MnDocumentSwitcherItem | undefined): void {
    if (!item) return
    this._emit<MnDocumentSwitcherIntentDetail>('mn-document-switcher-document-intent-end', {
      graphId: this._graphIdFor(item),
      documentId: item.kind === 'document'
        ? trimmed(item.documentId) || item.id
        : item.documentId,
      item,
    })
  }

  private _openItem(item: MnDocumentSwitcherItem | undefined, split = false): void {
    if (!item) return
    if (item.kind === 'document') {
      const documentId = trimmed(item.documentId) || item.id
      const detail: MnDocumentSwitcherOpenDocumentDetail = {
        graphId: this._graphIdFor(item),
        documentId,
        item,
      }
      this._emit<MnDocumentSwitcherOpenDocumentDetail>(
        split ? 'mn-document-switcher-open-document-split' : 'mn-document-switcher-open-document',
        detail,
      )
      this._emit('document-open', detail)
      if (split) this._emit('document-open-split', { graphId: detail.graphId, docId: documentId, documentId })
    } else {
      const detail: MnDocumentSwitcherOpenBlockDetail = {
        graphId: this._graphIdFor(item),
        documentId: item.documentId,
        blockId: item.blockId,
        item,
      }
      this._emit<MnDocumentSwitcherOpenBlockDetail>('mn-document-switcher-open-block', detail)
      this._emit('document-open', detail)
    }
    this._close()
  }

  private _wireItem(item: MnDocumentSwitcherItem | undefined): void {
    if (!item) return
    const detail: MnDocumentSwitcherWireTargetDetail = item.kind === 'document'
      ? {
          graphId: this._graphIdFor(item),
          documentId: trimmed(item.documentId) || item.id,
          item,
        }
      : {
          graphId: this._graphIdFor(item),
          documentId: item.documentId,
          blockId: item.blockId,
          item,
        }
    this._emit<MnDocumentSwitcherWireTargetDetail>('mn-document-switcher-wire-target', detail)
  }

  private _selectItem(item: MnDocumentSwitcherItem | undefined, forceOpen = false): void {
    if (!item) return
    if (this.wireMode && !forceOpen) {
      this._wireItem(item)
      return
    }
    this._openItem(item)
  }

  private _handleKeydown(event: KeyboardEvent): void {
    if (!this.open) return

    if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 's' && this.scope !== 'actions' && this.scope !== 'graphs') {
      event.preventDefault()
      this._toggleSemantic()
      return
    }

    if (event.key === 'Escape') {
      event.preventDefault()
      this._close()
      return
    }

    const length = this._listLength()
    if (length <= 0) return

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      this._revealSelection = true
      this.selectedIndex = this._clampedIndex(this.selectedIndex + 1)
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      this._revealSelection = true
      this.selectedIndex = this._clampedIndex(this.selectedIndex - 1)
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      if (this.scope === 'actions') {
        this._selectAction(this._visibleActions()[this.selectedIndex])
      } else if (this.scope === 'graphs') {
        this._selectGraph(this._visibleGraphs()[this.selectedIndex])
      } else {
        const row = this._itemRows()[this.selectedIndex]
        if (row?.type === 'graph') this._selectGraph(row.graph)
        else this._selectItem(row?.item, event.metaKey || event.ctrlKey)
      }
    }
  }

  /**
   * Keep the selected row inside the results list's view: scroll the list
   * just enough, up or down. Sets scrollTop on the list itself, not
   * scrollIntoView, which would also scroll the page around the dialog.
   */
  private _scrollSelectedRowIntoView(): void {
    const list = this.renderRoot.querySelector<HTMLElement>('.results')
    const row = list?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')
    if (!list || !row) return
    const rowBox = row.getBoundingClientRect()
    const listBox = list.getBoundingClientRect()
    if (rowBox.top < listBox.top) {
      list.scrollTop -= listBox.top - rowBox.top
    } else if (rowBox.bottom > listBox.bottom) {
      list.scrollTop += rowBox.bottom - listBox.bottom
    }
  }

  private _itemIcon(item: MnDocumentSwitcherItem): string {
    if (item.kind === 'block') return 'hash'
    return 'file-text'
  }

  private _renderItem(item: MnDocumentSwitcherItem, index: number): TemplateResult {
    const selected = index === this.selectedIndex
    const badge = badgeFor(item)
    const semanticBadge = badge === 'semantic' || badge === 'hybrid'
    return html`
      <div
        class="row"
        role="option"
        data-selected=${selected ? 'true' : 'false'}
        aria-selected=${selected ? 'true' : 'false'}
        data-item-id=${item.id}
        @click=${() => this._selectItem(item)}
        @mouseenter=${() => {
          this.selectedIndex = index
          this._intentItem(item)
        }}
        @contextmenu=${(event: MouseEvent) => this._openContextMenu(event, item)}
      >
        <span class="row-icon" aria-hidden="true">${icon(this._itemIcon(item), { size: 16 })}</span>
        <span class="row-content">
          <span class="row-top">
            <span class="row-label">${midText(item.label)}</span>
            <span class="badge" data-tone=${semanticBadge ? 'semantic' : 'default'}>${badge}</span>
          </span>
          ${item.kind === 'block' && trimmed(item.snippet)
            ? html`<span class="row-snippet">${item.snippet}</span>`
            : nothing}
          ${trimmed(item.path) ? html`<span class="row-path">${midText(item.path)}</span>` : nothing}
        </span>
      </div>
    `
  }

  private _renderAction(action: MnDocumentSwitcherAction, index: number): TemplateResult {
    const selected = index === this.selectedIndex
    return html`
      <div
        class="row"
        role="option"
        data-selected=${selected ? 'true' : 'false'}
        aria-selected=${selected ? 'true' : 'false'}
        data-action-id=${action.id}
        @click=${() => this._selectAction(action)}
        @mouseenter=${() => { this.selectedIndex = index }}
      >
        <span class="row-icon" aria-hidden="true">${icon(action.icon || 'zap', { size: 16 })}</span>
        <span class="row-content">
          <span class="row-top">
            <span class="row-label">${action.label}</span>
            ${trimmed(action.category) ? html`<span class="badge">${action.category}</span>` : nothing}
            ${trimmed(action.shortcut) ? html`<span class="badge">${action.shortcut}</span>` : nothing}
          </span>
        </span>
      </div>
    `
  }

  private _renderGraph(graph: MnDocumentSwitcherGraph, index: number): TemplateResult {
    const selected = index === this.selectedIndex
    const current = graph.id === trimmed(this.graphId)
    return html`
      <div
        class="row"
        role="option"
        data-selected=${selected ? 'true' : 'false'}
        aria-selected=${selected ? 'true' : 'false'}
        data-graph-id=${graph.id}
        @click=${() => this._selectGraph(graph)}
        @mouseenter=${() => { this.selectedIndex = index }}
      >
        <span class="row-icon" aria-hidden="true">${icon('graph-star', { size: 16 })}</span>
        <span class="row-content">
          <span class="row-top">
            <span class="row-label">${midText(graph.label)}</span>
            ${this.scope === 'all' ? html`<span class="badge">Graph</span>` : nothing}
            ${current ? html`<span class="badge">Open now</span>` : nothing}
          </span>
        </span>
      </div>
    `
  }

  private _openContextMenu(event: MouseEvent, item: MnDocumentSwitcherItem): void {
    event.preventDefault()
    event.stopPropagation()
    this._contextItem = item
    const entries: MenuEntry[] = [
      { id: 'open', label: 'Open', icon: 'file-text' },
      { id: 'open-split', label: 'Open in split view', icon: 'panel-left', disabled: item.kind !== 'document' },
      { type: 'divider' },
      { id: 'wire-to', label: 'Wire to this item', icon: 'wire' },
    ]
    if (!this.contextMenu) return
    this.contextMenu.items = entries
    this.contextMenu.show({ x: event.clientX, y: event.clientY })
  }

  private _handleContextSelect(event: CustomEvent<MenuSelectDetail>): void {
    const item = this._contextItem
    if (!item) return
    switch (event.detail.id) {
      case 'open':
        this._openItem(item)
        break
      case 'open-split':
        this._openItem(item, true)
        break
      case 'wire-to':
        this._wireItem(item)
        break
    }
  }

  /**
   * Where a tab's search stands. Documents and graphs are matched here at
   * once; blocks come from the host, so Blocks (and All) search while
   * status is 'loading'. Null when the tab has nothing to show: no query, or
   * a scope the host did not search.
   */
  private _scopeProgress(scope: MnDocumentSwitcherScope): { readonly searching: true } | { readonly searching: false; readonly count: number } | null {
    const query = trimmed(this.query)
    if (!query || this.scope === 'actions' || this.status === 'error') return null
    const blocksSearched = (this.scope === 'all' || this.scope === 'blocks') && query.length >= 2
    const blocksPending = blocksSearched && this.status === 'loading'
    switch (scope) {
      case 'documents':
        if (this.scope !== 'all' && this.scope !== 'documents') return null
        return { searching: false, count: this.items.filter(item => item.kind !== 'block').length }
      case 'graphs':
        return { searching: false, count: this._visibleGraphs().length }
      case 'blocks':
        if (!blocksSearched) return null
        return blocksPending ? { searching: true } : { searching: false, count: this.items.filter(item => item.kind === 'block').length }
      case 'all':
        if (this.scope !== 'all') return null
        return blocksPending ? { searching: true } : { searching: false, count: this._itemRows().length }
      default:
        return null
    }
  }

  private _renderScopeProgress(scope: MnDocumentSwitcherScope): unknown {
    const progress = this._scopeProgress(scope)
    if (!progress) return nothing
    if (progress.searching) {
      return html`<span class="tab-progress searching" aria-hidden="true">${icon('search', { size: 11 })}</span>`
    }
    // Keyed by the query: a new search plays the check again; a later
    // reordering of the same results (salience) does not.
    return keyed(`${trimmed(this.query)}|${this.scope}`, html`
      <span class="tab-progress done" aria-hidden="true">
        <span class="check">${icon('check', { size: 12, strokeWidth: 2.6 })}</span>
        <span class="count">${progress.count}</span>
      </span>
    `)
  }

  private _renderScopeButton(scope: MnDocumentSwitcherScope, label: string): TemplateResult {
    const progress = this._scopeProgress(scope)
    return html`
      <button
        type="button"
        class="scope-button"
        data-active=${this.scope === scope ? 'true' : 'false'}
        data-progress=${progress ? (progress.searching ? 'searching' : 'done') : 'none'}
        aria-busy=${progress?.searching ? 'true' : 'false'}
        @click=${() => this._setScope(scope)}
      >${label}${this._renderScopeProgress(scope)}</button>
    `
  }

  private _renderSortButton(sort: MnDocumentSwitcherSort, label: string): TemplateResult {
    return html`
      <button
        type="button"
        class="sort-button"
        data-active=${this.sort === sort ? 'true' : 'false'}
        @click=${() => this._setSort(sort)}
      >${label}</button>
    `
  }

  render(): TemplateResult | typeof nothing {
    if (!this.open) return nothing
    const actionsMode = this.scope === 'actions'
    const graphsMode = this.scope === 'graphs'
    const statusText = graphsMode ? '' : this._statusText()
    const allGraphs = this._allScopeGraphs()
    const resultCount = actionsMode ? this._visibleActions().length : graphsMode ? this._visibleGraphs().length : this.items.length + allGraphs.length
    // Search reaches one graph at a time; the words say so (Eschaton, 2026-11-18).
    const searchLabel = actionsMode ? 'Run a command' : graphsMode ? 'Find a graph' : 'Search this graph'
    return html`
      <div class="backdrop" @click=${this._close}></div>
      <section
        class="container"
        role="dialog"
        aria-modal="true"
        aria-label=${searchLabel}
        @keydown=${this._handleKeydown}
      >
        <div class="input-row">
          <span class="leading-icon" aria-hidden="true">${icon(actionsMode ? 'zap' : 'search', { size: 18 })}</span>
          ${actionsMode || graphsMode
            ? nothing
            : html`
                <button
                  type="button"
                  class="semantic-button"
                  title="Fuzzy search"
                  aria-label="Fuzzy search"
                  aria-pressed=${this.semanticEnabled ? 'true' : 'false'}
                  @click=${this._toggleSemantic}
                >${icon('search', { size: 14 })}</button>
              `}
          <input
            autocapitalize="off"
            autocorrect="off"
            spellcheck="false"
            writingsuggestions="false"
            class="input"
            type="text"
            placeholder=${`${searchLabel}…`}
            aria-label=${searchLabel}
            .value=${this.query}
            @input=${this._queryChanged}
            autofocus
          />
        </div>

        <div class="sr-only" role="status" aria-live="polite" aria-atomic="true">
          ${resultCount > 0 ? `${resultCount} result${resultCount === 1 ? '' : 's'}` : this._emptyText()}
        </div>

        <div class="controls">
          <!-- Commands open from ⌘K; search (⌘O) has no Actions tab, and the
               command list has no search tabs (Eschaton, 2026-11-18). -->
          <div class="scope-group" role="group" aria-label="Search scope" ?hidden=${actionsMode}>
            ${this._renderScopeButton('all', 'All')}
            ${this._renderScopeButton('documents', 'Documents')}
            ${this._renderScopeButton('blocks', 'Blocks')}
            ${this._renderScopeButton('graphs', 'Graphs')}
          </div>
          <div class="sort-group" role="group" aria-label="Sort results">
            ${actionsMode || graphsMode
              ? nothing
              : html`
                  ${this._renderSortButton('smart', 'Smart')}
                  ${this._renderSortButton('exact', 'Exact')}
                  ${this._renderSortButton('alphabetical', 'A-Z')}
                `}
            <span class="status" data-tone=${this.status === 'error' ? 'error' : 'default'}>${statusText}</span>
            ${actionsMode || graphsMode || this.wireMode
              ? nothing
              : html`<button
                  type="button"
                  class="sort-button"
                  title="Find and replace this text across the graph"
                  @click=${() => {
                    this._emit<MnDocumentSwitcherReplaceDetail>('mn-document-switcher-replace', { query: this.query })
                  }}
                >Replace in Graph…</button>`}
          </div>
        </div>

        <div class="results" role="listbox" aria-label=${actionsMode ? 'Actions' : 'Search results'}>
          ${resultCount === 0
            ? html`<div class="empty" role="status">${this._emptyText()}</div>`
            : actionsMode
              ? this._visibleActions().map((action, index) => this._renderAction(action, index))
              : graphsMode
                ? this._visibleGraphs().map((graph, index) => this._renderGraph(graph, index))
                : repeat(this._itemRows(), row => row.key, (row, index) => row.type === 'graph'
                    ? this._renderGraph(row.graph, index)
                    : this._renderItem(row.item, index))}
        </div>

        <div class="hint">
          <span><kbd>Up/Down</kbd> navigate</span>
          <span><kbd>Enter</kbd> ${actionsMode ? 'run' : graphsMode ? 'switch' : (this.wireMode ? 'wire' : 'open')}</span>
          ${!actionsMode && !graphsMode && this.wireMode ? html`<span><kbd>Mod+Enter</kbd> open</span>` : nothing}
          <span><kbd>Esc</kbd> close</span>
          ${!actionsMode && !graphsMode ? html`<span><kbd>Mod+Shift+S</kbd> fuzzy</span>` : nothing}
        </div>
      </section>
      <mn-context-menu @mn-select=${this._handleContextSelect}></mn-context-menu>
    `
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mn-document-switcher': MnDocumentSwitcher
  }
}
