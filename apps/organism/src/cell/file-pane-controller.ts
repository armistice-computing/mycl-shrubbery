import {
  DEFAULT_FILE_PANE_GROUPING,
  DEFAULT_FILE_PANE_SORT,
  type FilePaneColumnPathChangeDetail,
  type FilePaneGrouping,
  type FilePaneSelectionDetail,
  type FilePaneSort,
} from '@shrubbery/nucleus'

export interface FilePaneStorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface FilePaneSessionState {
  readonly sort: FilePaneSort
  readonly grouping: FilePaneGrouping
  readonly selectedIds: readonly string[]
  readonly selectionAnchorId: string | null
  readonly columnPaths: Readonly<Record<string, readonly string[]>>
  readonly favoriteIds: readonly string[]
  readonly favoritesDirty: boolean
}

const STORAGE_PREFIX = 'shrubbery:file-pane:v1'

function defaultState(): FilePaneSessionState {
  return {
    sort: { ...DEFAULT_FILE_PANE_SORT },
    grouping: { ...DEFAULT_FILE_PANE_GROUPING },
    selectedIds: [],
    selectionAnchorId: null,
    columnPaths: {},
    favoriteIds: [],
    favoritesDirty: false,
  }
}

function storageKey(graphId: string): string {
  return `${STORAGE_PREFIX}:${encodeURIComponent(graphId)}`
}

function isSortCriterion(value: unknown): value is FilePaneSort['criterion'] {
  return value === 'manual'
    || value === 'alphabetical'
    || value === 'created'
    || value === 'updated'
    || value === 'last-accessed'
    || value === 'connectivity'
}

function normalizedState(value: unknown): FilePaneSessionState {
  if (!value || typeof value !== 'object') return defaultState()
  const record = value as Record<string, unknown>
  const sortRecord = record.sort && typeof record.sort === 'object'
    ? record.sort as Record<string, unknown>
    : {}
  const groupingRecord = record.grouping && typeof record.grouping === 'object'
    ? record.grouping as Record<string, unknown>
    : {}
  const rawPaths = record.columnPaths && typeof record.columnPaths === 'object'
    ? record.columnPaths as Record<string, unknown>
    : {}
  const columnPaths: Record<string, readonly string[]> = {}
  for (const [sectionId, ids] of Object.entries(rawPaths)) {
    if (!Array.isArray(ids)) continue
    columnPaths[sectionId] = [...new Set(ids.filter((id): id is string => typeof id === 'string'))]
  }
  const selectedIds = Array.isArray(record.selectedIds)
    ? [...new Set(record.selectedIds.filter((id): id is string => typeof id === 'string'))]
    : []
  const favoriteIds = Array.isArray(record.favoriteIds)
    ? [...new Set(record.favoriteIds.filter((id): id is string => typeof id === 'string' && id.length > 0))]
    : []
  return {
    sort: {
      criterion: isSortCriterion(sortRecord.criterion) ? sortRecord.criterion : DEFAULT_FILE_PANE_SORT.criterion,
      direction: sortRecord.direction === 'desc' ? 'desc' : 'asc',
      foldersFirst: sortRecord.foldersFirst !== false,
    },
    // Only showFolders is read: a stored `separateArtifacts` from before
    // files left the sidebar is ignored, and the next write drops it.
    grouping: {
      showFolders: groupingRecord.showFolders !== false,
      showWireCounts: groupingRecord.showWireCounts === true,
    },
    selectedIds,
    selectionAnchorId: typeof record.selectionAnchorId === 'string' ? record.selectionAnchorId : null,
    columnPaths,
    favoriteIds,
    favoritesDirty: record.favoritesDirty === true,
  }
}

function cloneState(state: FilePaneSessionState): FilePaneSessionState {
  return {
    sort: { ...state.sort },
    grouping: { ...state.grouping },
    selectedIds: [...state.selectedIds],
    selectionAnchorId: state.selectionAnchorId,
    columnPaths: Object.fromEntries(
      Object.entries(state.columnPaths).map(([sectionId, ids]) => [sectionId, [...ids]]),
    ),
    favoriteIds: [...state.favoriteIds],
    favoritesDirty: state.favoritesDirty,
  }
}

/**
 * Per-graph, per-tab presentation authority for the controlled file pane.
 * Canonical document/folder data never enters this controller.
 */
export class FilePaneController {
  private readonly states = new Map<string, FilePaneSessionState>()

  constructor(
    private readonly storage: FilePaneStorageLike | null,
    private readonly durableStorage: FilePaneStorageLike | null = null,
  ) {}

  private favoritesStorageKey(graphId: string): string {
    return `${storageKey(graphId)}:favorites`
  }

  private readDurableFavoriteIds(graphId: string): readonly string[] | null {
    try {
      const raw = this.durableStorage?.getItem(this.favoritesStorageKey(graphId))
      return raw ? normalizedState({ favoriteIds: JSON.parse(raw) }).favoriteIds : null
    } catch {
      return null
    }
  }

  snapshot(graphId: string): FilePaneSessionState {
    const existing = this.states.get(graphId)
    if (existing) return cloneState(existing)
    let initial = defaultState()
    let restoredFromSession = false
    const raw = this.storage?.getItem(storageKey(graphId))
    if (raw) {
      try {
        initial = normalizedState(JSON.parse(raw))
        restoredFromSession = true
      } catch {
        initial = defaultState()
      }
    }
    if (!restoredFromSession) {
      const durableRaw = this.durableStorage?.getItem(`${storageKey(graphId)}:sort`)
      if (durableRaw) {
        try {
          initial = {
            ...initial,
            sort: normalizedState({ sort: JSON.parse(durableRaw) }).sort,
          }
        } catch {
          initial = defaultState()
        }
      }
    }
    const durableFavorites = this.readDurableFavoriteIds(graphId)
    if (!initial.favoritesDirty && durableFavorites) {
      initial = { ...initial, favoriteIds: durableFavorites }
    }
    this.states.set(graphId, initial)
    return cloneState(initial)
  }

  setSort(graphId: string, sort: FilePaneSort): FilePaneSessionState {
    const next = this.update(graphId, { sort: normalizedState({ sort }).sort })
    try {
      this.durableStorage?.setItem(`${storageKey(graphId)}:sort`, JSON.stringify(next.sort))
    } catch {
      // A denied or quota-limited durable write must not break the session update.
    }
    return next
  }

  setGrouping(graphId: string, grouping: FilePaneGrouping): FilePaneSessionState {
    return this.update(graphId, { grouping: normalizedState({ grouping }).grouping })
  }

  setSelection(graphId: string, detail: FilePaneSelectionDetail): FilePaneSessionState {
    return this.update(graphId, {
      selectedIds: [...new Set(detail.ids)],
      selectionAnchorId: detail.anchorId,
    })
  }

  async setFavorite(graphId: string, documentId: string, favorite: boolean): Promise<FilePaneSessionState> {
    if (!documentId) return this.snapshot(graphId)
    const commit = (): FilePaneSessionState => {
      const current = this.snapshot(graphId)
      const latest = current.favoritesDirty
        ? current.favoriteIds
        : this.readDurableFavoriteIds(graphId) ?? current.favoriteIds
      const favoriteIds = favorite
        ? latest.includes(documentId) ? latest : [...latest, documentId]
        : latest.filter(id => id !== documentId)
      const next = this.update(graphId, { favoriteIds, favoritesDirty: true })
      try {
        this.durableStorage?.setItem(this.favoritesStorageKey(graphId), JSON.stringify(next.favoriteIds))
        return this.update(graphId, { favoritesDirty: false })
      } catch {
        return next
      }
    }
    const locks = globalThis.navigator?.locks
    return locks ? locks.request(this.favoritesStorageKey(graphId), { mode: 'exclusive' }, commit) : commit()
  }

  setColumnPath(graphId: string, detail: FilePaneColumnPathChangeDetail): FilePaneSessionState {
    const current = this.snapshot(graphId)
    return this.update(graphId, {
      columnPaths: {
        ...current.columnPaths,
        [detail.sectionId]: [...new Set(detail.folderIds)],
      },
    })
  }

  syncFromStorageKey(key: string | null): boolean {
    if (!key) return false
    let changed = false
    for (const graphId of this.states.keys()) {
      if (key !== this.favoritesStorageKey(graphId)) continue
      const favoriteIds = this.readDurableFavoriteIds(graphId)
      if (!favoriteIds) continue
      const current = this.snapshot(graphId)
      const unchanged = JSON.stringify(current.favoriteIds) === JSON.stringify(favoriteIds)
      if (current.favoritesDirty && !unchanged) continue
      if (!current.favoritesDirty && unchanged) continue
      const next = normalizedState({
        ...current,
        favoriteIds: current.favoritesDirty ? current.favoriteIds : favoriteIds,
        favoritesDirty: false,
      })
      this.states.set(graphId, next)
      try {
        this.storage?.setItem(storageKey(graphId), JSON.stringify(next))
      } catch {
        // The in-memory view still follows the other window's durable write.
      }
      changed = true
    }
    return changed
  }

  clearTransientSelection(graphId: string): FilePaneSessionState {
    return this.update(graphId, { selectedIds: [], selectionAnchorId: null })
  }

  private update(graphId: string, patch: Partial<FilePaneSessionState>): FilePaneSessionState {
    const next = normalizedState({ ...this.snapshot(graphId), ...patch })
    this.states.set(graphId, next)
    this.storage?.setItem(storageKey(graphId), JSON.stringify(next))
    return cloneState(next)
  }
}
