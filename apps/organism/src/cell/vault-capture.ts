/**
 * The native vault capture (Door 1): choose a folder or a .zip, scan it, and
 * page through what was found. The contract is Epsilon's,
 * garden docs/door1-native-capture.md. This is the only module that names
 * its commands.
 *
 * A ready capture is a preview. Nothing is in the graph yet: the step that
 * writes it there does not exist, so `graphWrites` is always false here.
 * The commands are Tauri invokes from the main window only. There is no
 * HTTP or MCP route.
 */

/**
 * What the chooser asks for. folder and zip are a vault. The other three are
 * another app's export, which the node converts to a vault before the scan:
 * one Trello board's .json, a downloaded OneNote notebook folder, or one
 * OneNote .one section. Contract proposed to Epsilon in dispatch msg-b414f89f.
 */
export type VaultSourceKind = 'folder' | 'zip' | 'trello' | 'onenote-folder' | 'onenote-section'

/** The kinds every build with Door 1 can choose. */
export const VAULT_BASE_SOURCE_KINDS: readonly VaultSourceKind[] = ['folder', 'zip']

const SOURCE_KINDS: readonly VaultSourceKind[] = ['folder', 'zip', 'trello', 'onenote-folder', 'onenote-section']

/**
 * What a conversion found in the export, kept apart from what the graph will
 * hold. Counts and notes are the node's words; the window does not know the
 * formats.
 */
export interface VaultConversion {
  readonly format: string
  readonly counts: ReadonlyArray<{ readonly label: string; readonly count: number }>
  /** What did not come over, and other warnings. */
  readonly notes: readonly string[]
}

export type VaultCaptureState = 'capturing' | 'ready' | 'failed' | 'cancelled' | 'revoked' | 'expired'

export type VaultEntryKind = 'directory' | 'note' | 'attachment'

export interface VaultCaptureEntry {
  readonly index: number
  /** Relative to the chosen root. Render as text, never as HTML. */
  readonly path: string
  readonly kind: VaultEntryKind
  readonly bytes: number
  readonly sha256: string
}

export type VaultSelection =
  | { readonly state: 'cancelled' }
  | { readonly state: 'capturing'; readonly scanId: string; readonly graphId: string }

export interface VaultCaptureStatus {
  readonly state: VaultCaptureState
  readonly expiresAt: number | null
  readonly fingerprint: string | null
  readonly error: string | null
  readonly totalEntries: number
  readonly entries: readonly VaultCaptureEntry[]
  readonly nextOffset: number | null
  /** The page reached the end of the entries. Not the scan's phase: read `state`. */
  readonly complete: boolean
  /** The import job already committed from this capture, if any. Resume it; never re-import. */
  readonly jobId: string | null
  /** Present when the source was another app's export. */
  readonly conversion?: VaultConversion | null
}

export interface VaultCancelResult {
  readonly state: VaultCaptureState
  readonly cancelled: boolean
}

export type VaultInvoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>

interface TauriGlobal {
  readonly __TAURI_INTERNALS__?: { readonly invoke?: VaultInvoke }
}

/** The largest page the node serves. */
export const VAULT_PAGE_LIMIT = 50

export function nativeVaultInvoke(): VaultInvoke | null {
  return (globalThis as TauriGlobal).__TAURI_INTERNALS__?.invoke ?? null
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {}
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
}

const STATES: readonly VaultCaptureState[] = ['capturing', 'ready', 'failed', 'cancelled', 'revoked', 'expired']
const KINDS: readonly VaultEntryKind[] = ['directory', 'note', 'attachment']

function captureState(value: unknown): VaultCaptureState {
  return STATES.includes(value as VaultCaptureState) ? value as VaultCaptureState : 'failed'
}

function entryFrom(value: unknown): VaultCaptureEntry | null {
  const raw = record(value)
  const path = text(raw.path)
  if (!path) return null
  return {
    index: count(raw.index),
    path,
    kind: KINDS.includes(raw.kind as VaultEntryKind) ? raw.kind as VaultEntryKind : 'attachment',
    bytes: count(raw.bytes),
    sha256: text(raw.sha256) ?? '',
  }
}

export function vaultConversionFrom(value: unknown): VaultConversion | null {
  if (!value || typeof value !== 'object') return null
  const raw = record(value)
  const counts = Array.isArray(raw.counts)
    ? raw.counts.flatMap((item) => {
      const c = record(item)
      const label = text(c.label)
      return label ? [{ label, count: count(c.count) }] : []
    })
    : []
  const notes = Array.isArray(raw.notes) ? raw.notes.map(text).filter((n): n is string => n !== null) : []
  return { format: text(raw.format) ?? '', counts, notes }
}

/** Reads vault_source_kinds. Anything it does not name stays off. */
export function vaultSourceKindsFrom(value: unknown): ReadonlySet<VaultSourceKind> {
  const raw = record(value)
  const kinds = Array.isArray(raw.kinds) ? raw.kinds : []
  return new Set([
    ...VAULT_BASE_SOURCE_KINDS,
    ...kinds.filter((kind): kind is VaultSourceKind => SOURCE_KINDS.includes(kind as VaultSourceKind)),
  ])
}

let offeredKinds: ReadonlySet<VaultSourceKind> = new Set(VAULT_BASE_SOURCE_KINDS)

/** The kinds this build's node can choose, as last asked. Base kinds until asked. */
export function offeredVaultSourceKinds(): ReadonlySet<VaultSourceKind> {
  return offeredKinds
}

/**
 * Asks the node which kinds it can choose. A node without the command (a
 * build from before the format imports) offers the base kinds only, so the
 * window never shows a Trello or OneNote button that cannot work.
 */
export async function probeVaultSourceKinds(invoke: VaultInvoke | null): Promise<ReadonlySet<VaultSourceKind>> {
  if (!invoke) return offeredKinds
  try {
    offeredKinds = vaultSourceKindsFrom(await invoke('vault_source_kinds', {}))
  } catch {
    offeredKinds = new Set(VAULT_BASE_SOURCE_KINDS)
  }
  return offeredKinds
}

/** For the dev server's mock and tests. */
export function setOfferedVaultSourceKinds(kinds: Iterable<VaultSourceKind>): void {
  offeredKinds = new Set([...VAULT_BASE_SOURCE_KINDS, ...kinds])
}

export function vaultSelectionFrom(value: unknown): VaultSelection {
  const raw = record(value)
  const scanId = text(raw.scanId)
  const graphId = text(raw.graphId)
  if (raw.state === 'capturing' && scanId && graphId) return { state: 'capturing', scanId, graphId }
  return { state: 'cancelled' }
}

export function vaultStatusFrom(value: unknown): VaultCaptureStatus {
  const raw = record(value)
  const entries = Array.isArray(raw.entries)
    ? raw.entries.map(entryFrom).filter((entry): entry is VaultCaptureEntry => entry !== null)
    : []
  return {
    state: captureState(raw.state),
    expiresAt: typeof raw.expiresAt === 'number' ? raw.expiresAt : null,
    fingerprint: text(raw.fingerprint),
    error: text(raw.error),
    totalEntries: count(raw.totalEntries),
    entries,
    nextOffset: typeof raw.nextOffset === 'number' ? raw.nextOffset : null,
    complete: raw.complete === true,
    jobId: text(raw.jobId) || null,
    conversion: vaultConversionFrom(raw.conversion),
  }
}

/**
 * A capture command's refusal, with the node's safe words. The node refuses
 * with `{code, message}` (Epsilon's bridge, garden vault_ui::Error) or, in
 * older builds, a bare string. `code` is the node's: for example expired,
 * busy, stale_source, source_unavailable or unsupported_format.
 */
export class VaultCaptureError extends Error {
  constructor(readonly code: string | null, message: string) {
    super(message)
    this.name = 'VaultCaptureError'
  }
}

/** Turns what invoke rejected with into an Error whose message a person can read. */
export function vaultCaptureErrorFrom(error: unknown): Error {
  if (error instanceof Error) return error
  if (typeof error === 'string') return new VaultCaptureError(null, error)
  const raw = record(error)
  const message = text(raw.message) ?? 'The import source could not be read.'
  return new VaultCaptureError(text(raw.code), message)
}

export class VaultCaptureClient {
  constructor(private readonly invoke: VaultInvoke) {}

  /** Calls the node at once (a closing dialog's cancel must not wait a tick). */
  private call(command: string, args: Record<string, unknown>): Promise<unknown> {
    return this.invoke(command, args).catch((error: unknown) => { throw vaultCaptureErrorFrom(error) })
  }

  /** Opens the system chooser. Cancelling it makes no scan. */
  async select(graphId: string, kind: VaultSourceKind): Promise<VaultSelection> {
    return vaultSelectionFrom(await this.call('select_vault_source', { graphId, kind }))
  }

  async status(graphId: string, scanId: string, offset = 0, limit = VAULT_PAGE_LIMIT): Promise<VaultCaptureStatus> {
    const bounded = Math.min(VAULT_PAGE_LIMIT, Math.max(1, Math.floor(limit)))
    return vaultStatusFrom(await this.call('get_vault_capture_status', { graphId, scanId, offset, limit: bounded }))
  }

  async cancel(graphId: string, scanId: string): Promise<VaultCancelResult> {
    const raw = record(await this.call('cancel_vault_capture', { graphId, scanId }))
    return { state: captureState(raw.state), cancelled: raw.cancelled === true }
  }
}
