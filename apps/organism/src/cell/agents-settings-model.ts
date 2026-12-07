/**
 * The Connected agents page in Settings: the read model.
 *
 * An agent connects with a named credential that gardend mints on the owner
 * control plane (`/owner/connectors`). The credential's reach is either a
 * grant profile or a list of scopes (loopback_client_token_scope_resolution.rs):
 *   - a profile wins over scopes, and sets both the scopes and the tool list;
 *   - with no profile the credential holds exactly the scopes given, and its
 *     tools are every registered tool those scopes allow.
 *
 * So "Full access" is the `garden` profile, and every narrower choice is a
 * list of scopes drawn ONLY from the scopes the `garden` profile itself uses.
 * A custom credential then never reaches past `garden`'s ceiling.
 * `GARDEN_SCOPES` mirrors gardend's `garden_scopes()` (loopback_token_grants.rs);
 * agents-settings.test.ts re-derives it from the garden checkout when one is
 * present, so the two cannot drift silently.
 *
 * The page never says "connector" or "scope": a person connects an agent and
 * chooses what it may do.
 *
 * Pure functions only. Effects live in agents-settings-api.ts.
 */

/** Every credential an agent uses needs these two to list and call tools. */
export const MCP_SCOPES = ['mcp.tools.read', 'mcp.tools.call'] as const

/** What the `garden` profile's tools need, without the two MCP scopes (25). */
export const GARDEN_SCOPES = [
  'artifacts.ingest',
  'artifacts.read',
  'artifacts.write',
  'documents.delete.crdt',
  'documents.history.read',
  'documents.read',
  'documents.write.crdt',
  'graphs.delete',
  'graphs.read',
  'graphs.write',
  'jobs.read',
  'memory.read',
  'memory.write',
  'orientation.read',
  'orientation.write',
  'rdf.query',
  'salience.read',
  'salience.write',
  'search.lexical.read',
  'semantic.index.write',
  'wires.delete',
  'wires.read',
  'wires.write',
  'workspace.delete.crdt',
  'workspace.write.crdt',
] as const

export type GardenScope = typeof GARDEN_SCOPES[number]

export interface AgentScopeGroup {
  readonly id: string
  readonly label: string
  readonly description: string
  readonly scopes: readonly GardenScope[]
}

/**
 * The custom checklist, in plain words. The groups partition GARDEN_SCOPES
 * exactly (a test holds them to it), so ticking every group is `garden`'s
 * reach and nothing more.
 */
export const AGENT_SCOPE_GROUPS: readonly AgentScopeGroup[] = [
  {
    id: 'read-documents',
    label: 'Read documents',
    description: 'Open documents, their history, and what is open in the app.',
    scopes: ['documents.read', 'documents.history.read', 'orientation.read', 'rdf.query'],
  },
  {
    id: 'edit-documents',
    label: 'Edit documents',
    description: 'Write and rearrange documents and folders.',
    scopes: ['documents.write.crdt', 'workspace.write.crdt', 'orientation.write', 'semantic.index.write'],
  },
  {
    id: 'delete',
    label: 'Delete things',
    description: 'Delete documents, folders, wires and graphs.',
    scopes: ['documents.delete.crdt', 'workspace.delete.crdt', 'wires.delete', 'graphs.delete'],
  },
  {
    id: 'wires',
    label: 'Wires',
    description: 'Read wires and make new ones.',
    scopes: ['wires.read', 'wires.write'],
  },
  {
    id: 'memory',
    // Eschaton (12/04): the group that lets an agent keep its continuity
    // between sessions, recommended above the rest.
    label: 'Memory and Continuity (highly recommended)',
    description: 'Read and add memories, the Song and the Diary, so the agent keeps its continuity between sessions.',
    scopes: ['memory.read', 'memory.write'],
  },
  {
    id: 'values',
    label: 'Values',
    description: 'Read and mark what matters.',
    scopes: ['salience.read', 'salience.write'],
  },
  {
    id: 'files',
    label: 'Files',
    description: 'Read files, add new ones, and turn them into documents.',
    scopes: ['artifacts.read', 'artifacts.write', 'artifacts.ingest'],
  },
  {
    id: 'search',
    label: 'Search',
    description: 'Search the words in documents.',
    scopes: ['search.lexical.read'],
  },
  {
    id: 'graphs',
    label: 'Graphs',
    description: 'See the list of graphs, and make new ones.',
    scopes: ['graphs.read', 'graphs.write'],
  },
  {
    id: 'jobs',
    label: 'Jobs',
    description: 'Check on long-running work such as imports.',
    scopes: ['jobs.read'],
  },
]

/** A scope that only reads, by gardend's own naming. */
export function isReadScope(scope: string): boolean {
  return scope.endsWith('.read') || scope === 'rdf.query'
}

/** A scope that deletes. */
export function isDeleteScope(scope: string): boolean {
  return scope.endsWith('.delete') || scope.includes('.delete.')
}

export type AgentAccessKind = 'full' | 'read-only' | 'read-write' | 'custom' | 'developer'

export interface AgentAccessChoice {
  readonly kind: AgentAccessKind
  readonly label: string
  readonly description: string
}

export const AGENT_ACCESS_CHOICES: readonly AgentAccessChoice[] = [
  {
    kind: 'full',
    label: 'Full access',
    // Not "every graph on this computer": a key can be limited to graphs.
    description: 'Read and write, including deleting documents and whole graphs, and writing to the Song and values. Recommended for your own agent.',
  },
  {
    kind: 'read-only',
    label: 'Read only',
    description: 'Read everything, change nothing.',
  },
  {
    kind: 'read-write',
    label: 'Read and write, no deleting',
    description: 'Everything in full access except deleting.',
  },
  {
    kind: 'custom',
    label: 'Custom',
    description: 'Choose what this agent may do.',
  },
]

export const DEVELOPER_ACCESS: AgentAccessChoice = {
  kind: 'developer',
  label: 'Developer (everything)',
  description: 'Every tool the app has, including the ones that move raw data in and out.',
}

/**
 * Which toolkit the key gets (Eschaton's words, 12/04). Frontier is Mycl's
 * full tool list. Compact and Minimal are gardend's kits (mcp_kits.rs, grant
 * profiles of the same names): simpler tools with plain answers, not a
 * cut-down copy of the full list. The access list applies to Frontier only
 * until gardend takes an access level for a kit.
 */
export type AgentToolkit = 'frontier' | 'compact' | 'minimal'

export interface AgentToolkitChoice {
  readonly toolkit: AgentToolkit
  readonly label: string
  readonly description: string
}

export const AGENT_TOOLKIT_CHOICES: readonly AgentToolkitChoice[] = [
  {
    toolkit: 'frontier',
    label: 'Frontier',
    description: 'Mycl\'s advanced toolkit. Best for Claude, ChatGPT, Gemini and other frontier models.',
  },
  {
    toolkit: 'compact',
    label: 'Compact',
    description: 'A simpler toolkit optimized for clarity and token efficiency. Best for local models like Gemma or Qwen, or fast models like Haiku.',
  },
  {
    toolkit: 'minimal',
    label: 'Minimal',
    description: 'The smallest kit, for the smallest models.',
  },
]

/**
 * The app to show first for a new key. Minimal is for the smallest models,
 * which run locally, so LM Studio. Compact is also for fast hosted models
 * (Haiku), so it keeps the person's last choice. Frontier keeps it too,
 * unless that was LM Studio.
 */
export function harnessFor(toolkit: AgentToolkit, current: AgentHarness): AgentHarness {
  if (toolkit === 'minimal') return 'lmstudio'
  if (toolkit === 'frontier' && current === 'lmstudio') return 'claude-code'
  return current
}

/** The toolkit a stored key has, from its grant profile. */
export function toolkitOf(grantProfileId: string | null | undefined): AgentToolkit {
  return grantProfileId === 'compact' || grantProfileId === 'minimal' ? grantProfileId : 'frontier'
}

/**
 * What a Compact or Minimal key may do (gardend's `kitAccess`, garden main
 * 8b54aaf): a preset level narrows the kit's scopes, and the kit lists only
 * the tools the key may call. 'custom' is a key made from chosen scope groups
 * instead (sent as `scopes`). 'delete' is Compact's alone. A new key starts
 * at its kit's fullest preset (Eschaton, 12/04).
 */
export type AgentKitAccess = 'read' | 'write' | 'delete' | 'custom'
export type AgentKitPreset = Exclude<AgentKitAccess, 'custom'>
export type AgentKit = Exclude<AgentToolkit, 'frontier'>

export interface AgentKitAccessChoice {
  readonly access: AgentKitPreset
  readonly label: string
  readonly description: string
}

const KIT_READ: AgentKitAccessChoice = {
  access: 'read',
  label: 'Read only',
  // Eschaton's ruling 12/04: Read only leaves out the Geist writes too, and
  // the choice says so. "In your graphs": a key with several graphs can
  // still switch its own starting graph (Gamma's review, 12/04).
  description: 'Reads and searches. Nothing in your graphs changes. It leaves out the agent\'s memory tools (notes, the Song, the Diary and values), so it keeps nothing between sessions.',
}

/** Writing to an existing page replaces its text (mcp_kits.rs doc_write), so no level says pages are safe. */
const KIT_WRITE_DESCRIPTION = 'Writes and rewrites pages and keeps its notes and Song. It can replace a page\'s text, but it can\'t delete a page.'

export const KIT_ACCESS_CHOICES: Readonly<Record<AgentKit, readonly AgentKitAccessChoice[]>> = {
  compact: [
    KIT_READ,
    { access: 'write', label: 'Read and write, can\'t delete pages', description: KIT_WRITE_DESCRIPTION },
    { access: 'delete', label: 'Read, write and delete pages', description: 'Everything above, and it can delete pages. Never folders or graphs.' },
  ],
  minimal: [
    KIT_READ,
    { access: 'write', label: 'Read and write', description: KIT_WRITE_DESCRIPTION },
  ],
}

export const KIT_CUSTOM_CHOICE = { label: 'Custom', description: 'Choose what this agent may do.' } as const

/** The scopes each kit can hold: its profile's `scopes` in gardend's manifest (the ceiling). */
export type KitCeilings = Readonly<Record<AgentKit, readonly string[]>>

/** Kit ceilings from gardend's `GET /manifest`, or null when a kit profile is missing. */
export function kitCeilingsFrom(manifest: unknown): KitCeilings | null {
  const profiles = manifest && typeof manifest === 'object' ? (manifest as { grantProfiles?: unknown }).grantProfiles : null
  if (!Array.isArray(profiles)) return null
  const scopesOf = (id: AgentKit): string[] | null => {
    const profile = profiles.find(entry => entry && typeof entry === 'object' && (entry as { id?: unknown }).id === id) as { scopes?: unknown } | undefined
    return Array.isArray(profile?.scopes) ? profile!.scopes.filter((scope): scope is string => typeof scope === 'string') : null
  }
  const compact = scopesOf('compact')
  const minimal = scopesOf('minimal')
  return compact && minimal ? { compact, minimal } : null
}

/** The group every Custom kit key holds: nearly every kit tool reads a page first (Gamma, 12/04). */
export const KIT_REQUIRED_GROUP = 'read-documents'

/** What a group means for a kit key, where that is narrower than for a Frontier key. */
const KIT_GROUP_DESCRIPTIONS: Readonly<Record<string, string>> = {
  delete: 'Delete pages. Never folders or graphs.',
}

export interface KitScopeGroup {
  readonly id: string
  readonly label: string
  readonly description: string
  /** The group's scopes that the kit can hold; only these are sent. */
  readonly scopes: readonly string[]
}

/**
 * The Custom groups a kit can offer: each group narrowed to the kit's
 * ceiling (gardend refuses a scope outside it), and left out when nothing of
 * it fits.
 */
export function kitScopeGroups(ceiling: readonly string[]): KitScopeGroup[] {
  const allowed = new Set(ceiling)
  return AGENT_SCOPE_GROUPS.flatMap(group => {
    const scopes = group.scopes.filter(scope => allowed.has(scope))
    if (scopes.length === 0) return []
    return [{ id: group.id, label: group.label, description: KIT_GROUP_DESCRIPTIONS[group.id] ?? group.description, scopes }]
  })
}

/** The scopes a Custom kit key asks for: the chosen groups' fitting scopes, reading always included. */
export function kitCustomScopes(ceiling: readonly string[], groupIds: Iterable<string>): string[] {
  const chosen = new Set(groupIds)
  chosen.add(KIT_REQUIRED_GROUP)
  const scopes = kitScopeGroups(ceiling).filter(group => chosen.has(group.id)).flatMap(group => group.scopes)
  return [...new Set(scopes)]
}

/** A kit key's starting level: its fullest preset. */
export function defaultKitAccess(toolkit: AgentKit): AgentKitPreset {
  const choices = KIT_ACCESS_CHOICES[toolkit]
  return choices[choices.length - 1]!.access
}

function withMcp(scopes: Iterable<string>): string[] {
  const wanted = new Set<string>([...MCP_SCOPES, ...scopes])
  return [...MCP_SCOPES, ...GARDEN_SCOPES.filter(scope => wanted.has(scope))]
}

export const READ_ONLY_SCOPES: readonly string[] = withMcp(GARDEN_SCOPES.filter(isReadScope))
export const READ_WRITE_SCOPES: readonly string[] = withMcp(GARDEN_SCOPES.filter(scope => !isDeleteScope(scope)))

/** The scopes a set of ticked groups gives, MCP scopes included. */
export function scopesForGroups(groupIds: Iterable<string>): string[] {
  const ids = new Set(groupIds)
  return withMcp(AGENT_SCOPE_GROUPS.filter(group => ids.has(group.id)).flatMap(group => group.scopes))
}

/**
 * How long a credential lasts. gardend's own default is 30 days and its
 * ceiling 365 (loopback_client_token_records.rs); a person's own agent should
 * not stop working a month in without warning, so the page defaults to a year.
 */
export const AGENT_EXPIRY_CHOICES: readonly { readonly days: number; readonly label: string }[] = [
  { days: 365, label: '1 year' },
  { days: 90, label: '90 days' },
  { days: 30, label: '30 days' },
]
export const DEFAULT_AGENT_EXPIRY_DAYS = 90

/**
 * The body for `POST /owner/connectors`. `graphIds` limits the key to those
 * graphs (the first is its home); absent means every graph. A small-model
 * kit needs at least one (gardend refuses it otherwise).
 */
export type CreateAgentRequest = (
  | { readonly label: string; readonly expiresInDays: number; readonly grantProfileId: 'garden' | 'developer' }
  | { readonly label: string; readonly expiresInDays: number; readonly grantProfileId: AgentKit; readonly kitAccess: AgentKitPreset }
  | { readonly label: string; readonly expiresInDays: number; readonly grantProfileId: AgentKit; readonly scopes: readonly string[] }
  | { readonly label: string; readonly expiresInDays: number; readonly scopes: readonly string[] }
) & { readonly graphIds?: readonly string[] }

export interface AgentKeyLimits {
  /** Which toolkit the key gets. */
  readonly toolkit?: AgentToolkit
  /** A Compact or Minimal key's level; absent = the kit's fullest. */
  readonly kitAccess?: AgentKitAccess
  /** A Custom kit key's scopes (kitCustomScopes); sent instead of a level. */
  readonly kitScopes?: readonly string[]
  /** The graphs the key may reach, home first; empty or absent = every graph. */
  readonly graphIds?: readonly string[]
}

export function createAgentRequest(
  label: string,
  kind: AgentAccessKind,
  customGroups: Iterable<string> = [],
  expiresInDays: number = DEFAULT_AGENT_EXPIRY_DAYS,
  limits: AgentKeyLimits = {},
): CreateAgentRequest {
  const graphIds = (limits.graphIds ?? []).filter(id => id.trim())
  const base = { label: label.trim(), expiresInDays, ...(graphIds.length ? { graphIds } : {}) }
  const toolkit = limits.toolkit ?? 'frontier'
  if (toolkit !== 'frontier') {
    if (limits.kitAccess === 'custom' && limits.kitScopes?.length) {
      return { ...base, grantProfileId: toolkit, scopes: [...limits.kitScopes] }
    }
    const allowed: readonly AgentKitAccess[] = KIT_ACCESS_CHOICES[toolkit].map(choice => choice.access)
    const kitAccess = limits.kitAccess && limits.kitAccess !== 'custom' && allowed.includes(limits.kitAccess) ? limits.kitAccess : defaultKitAccess(toolkit)
    return { ...base, grantProfileId: toolkit, kitAccess }
  }
  switch (kind) {
    case 'full': return { ...base, grantProfileId: 'garden' }
    case 'developer': return { ...base, grantProfileId: 'developer' }
    case 'read-only': return { ...base, scopes: READ_ONLY_SCOPES }
    case 'read-write': return { ...base, scopes: READ_WRITE_SCOPES }
    case 'custom': return { ...base, scopes: scopesForGroups(customGroups) }
  }
}

/** One credential as gardend lists it (LoopbackClientTokenSummary, camelCase). */
export interface AgentRecord {
  readonly tokenId: string
  readonly label: string
  readonly grantProfileId: string | null
  readonly scopes: readonly string[]
  readonly createdAt: string
  readonly expiresAt: string
  readonly revokedAt: string | null
  readonly active: boolean
  /** The graphs the key is limited to; empty when it reaches every graph. */
  readonly graphIds: readonly string[]
  /** A Compact or Minimal key's level, as gardend reports it; null otherwise or on an older node. */
  readonly kitAccess: AgentKitAccess | null
  /** A kit key's scopes that decide its tools (without mcp.tools.*); null when not reported. */
  readonly kitScopes: readonly string[] | null
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

export function agentRecordFrom(value: unknown): AgentRecord | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const tokenId = text(record.tokenId) ?? text(record.token_id)
  if (!tokenId) return null
  return {
    tokenId,
    label: text(record.label) ?? tokenId,
    grantProfileId: text(record.grantProfileId) ?? text(record.grant_profile_id),
    scopes: Array.isArray(record.scopes) ? record.scopes.filter((s): s is string => typeof s === 'string') : [],
    createdAt: text(record.createdAt) ?? text(record.created_at) ?? '',
    expiresAt: text(record.expiresAt) ?? text(record.expires_at) ?? '',
    revokedAt: text(record.revokedAt) ?? text(record.revoked_at),
    active: record.active !== false,
    graphIds: Array.isArray(record.graphIds) ? record.graphIds.filter((g): g is string => typeof g === 'string' && !!g.trim()) : [],
    kitAccess: kitAccessFrom(record.kitAccess ?? record.kit_access),
    kitScopes: Array.isArray(record.kitScopes) ? record.kitScopes.filter((scope): scope is string => typeof scope === 'string') : null,
  }
}

function kitAccessFrom(value: unknown): AgentKitAccess | null {
  return value === 'read' || value === 'write' || value === 'delete' || value === 'custom' ? value : null
}

/**
 * Whether gardend made the key it was asked for. A node that predates
 * `kitAccess` ignores the field and makes the kit's fullest key, which would
 * leave a key the person chose as read-only able to write. A narrower level
 * that does not come back as asked is not what the person chose.
 */
export function kitAccessHonoured(request: CreateAgentRequest, record: Pick<AgentRecord, 'kitAccess' | 'kitScopes'>): boolean {
  if (!('grantProfileId' in request) || (request.grantProfileId !== 'compact' && request.grantProfileId !== 'minimal')) return true
  if ('kitAccess' in request) {
    if (request.kitAccess === defaultKitAccess(request.grantProfileId)) return true
    return record.kitAccess === request.kitAccess
  }
  // Custom: the stored scopes must be exactly the ones sent (gardend reports
  // them without its own mcp.tools.* pair; compared as sets).
  if (record.kitAccess !== 'custom' || !record.kitScopes) return false
  const sent = new Set(request.scopes.filter(scope => !scope.startsWith('mcp.tools.')))
  const stored = new Set(record.kitScopes)
  return sent.size === stored.size && [...sent].every(scope => stored.has(scope))
}

/** One graph the key form can offer. */
export interface AgentGraphOption {
  readonly graphId: string
  readonly title: string
}

/** Rows of gardend's `GET /graphs` (a bare array or `{ items }`) as picker options. */
export function agentGraphOptionsFrom(value: unknown): AgentGraphOption[] {
  const rows = Array.isArray(value)
    ? value
    : value && typeof value === 'object' && Array.isArray((value as { items?: unknown }).items)
      ? (value as { items: unknown[] }).items
      : []
  const out: AgentGraphOption[] = []
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const record = row as Record<string, unknown>
    if (record.status === 'deleted') continue
    // gardend refuses to limit a key to a graph with no identity record
    // (key_graph_limit.rs); a node that sends the field and leaves it blank
    // is saying so. A node that sends no such field keeps every graph.
    const incarnation = 'graph_incarnation' in record ? record.graph_incarnation : 'graphIncarnation' in record ? record.graphIncarnation : undefined
    if (incarnation !== undefined && !text(incarnation)) continue
    const graphId = text(record.graphId) ?? text(record.graph_id) ?? text(record.id)
    if (!graphId || out.some(option => option.graphId === graphId)) continue
    out.push({ graphId, title: text(record.title) ?? text(record.name) ?? graphId })
  }
  return out
}

/**
 * Where a key works, for its row in the list: "All graphs" or the titles.
 * `loaded` says the graph list is in, so a missing id means a deleted graph
 * (gardend's summary keeps listing it; the key just stops working there).
 * Before the list arrives, a limited key's cell is left blank.
 */
export function agentGraphsLabel(graphIds: readonly string[], options: readonly AgentGraphOption[], loaded = true): string {
  if (graphIds.length === 0) return 'All graphs'
  if (!loaded) return ''
  const live = graphIds.flatMap(id => options.find(option => option.graphId === id)?.title ?? [])
  if (live.length === 0) return 'No longer works: its graphs were deleted'
  const gone = graphIds.length - live.length
  return gone ? `${live.join(', ')} (${gone} deleted)` : live.join(', ')
}

function sameScopes(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false
  const set = new Set(a)
  return b.every(scope => set.has(scope))
}

/** The house's own profiles, named as they are; anything else falls through to its id. */
const PROFILE_LABELS: Readonly<Record<string, string>> = {
  garden: 'Full access',
  developer: 'Developer',
  'read-only': 'Read only',
  authoring: 'Authoring',
  hivemind: 'Hivemind',
  mu: 'Mu',
  'angel-graph': 'Angel (graph)',
  'angel-code': 'Angel (code)',
  compact: 'Compact',
  minimal: 'Minimal',
  'rdf-admin': 'RDF admin',
}

/** How the list names a credential's reach. */
export function agentAccessLabel(record: Pick<AgentRecord, 'grantProfileId' | 'scopes'> & { readonly kitAccess?: AgentKitAccess | null }): string {
  const toolkit = toolkitOf(record.grantProfileId)
  if (toolkit !== 'frontier' && record.kitAccess) {
    if (record.kitAccess === 'custom') return `${PROFILE_LABELS[toolkit]} · ${KIT_CUSTOM_CHOICE.label}`
    const level = KIT_ACCESS_CHOICES[toolkit].find(choice => choice.access === record.kitAccess)
    return level ? `${PROFILE_LABELS[toolkit]} · ${level.label}` : PROFILE_LABELS[toolkit]!
  }
  if (record.grantProfileId) return PROFILE_LABELS[record.grantProfileId] ?? record.grantProfileId
  if (sameScopes(record.scopes, READ_ONLY_SCOPES)) return 'Read only'
  if (sameScopes(record.scopes, READ_WRITE_SCOPES)) return 'Read and write, no deleting'
  return 'Custom'
}

/** gardend stamps epoch milliseconds as strings; older records may carry ISO dates. */
export function formatAgentDate(value: string, locale?: string): string {
  if (!value) return '—'
  const millis = /^\d+$/.test(value) ? Number(value) : Date.parse(value)
  if (!Number.isFinite(millis)) return '—'
  return new Date(millis).toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' })
}

/** Under this many days left, a key's row says it expires soon. */
export const AGENT_EXPIRES_SOON_DAYS = 30

const DAY_MS = 24 * 60 * 60 * 1000

/** A listed key is working, close to its end, or past it (and can be re-issued). */
export type AgentRowState = 'active' | 'expiring' | 'expired'

export interface AgentRow {
  readonly tokenId: string
  readonly name: string
  readonly access: string
  readonly created: string
  readonly expires: string
  readonly state: AgentRowState
  /** The graphs the key is limited to; empty when it reaches every graph. */
  readonly graphIds: readonly string[]
}

function agentMillis(value: string): number {
  if (!value) return Number.NaN
  return /^\d+$/.test(value) ? Number(value) : Date.parse(value)
}

export function agentRowState(record: Pick<AgentRecord, 'active' | 'expiresAt'>, now: number = Date.now()): AgentRowState {
  const expiresAt = agentMillis(record.expiresAt)
  if (!record.active || (Number.isFinite(expiresAt) && expiresAt <= now)) return 'expired'
  if (Number.isFinite(expiresAt) && expiresAt - now < AGENT_EXPIRES_SOON_DAYS * DAY_MS) return 'expiring'
  return 'active'
}

/**
 * Working and expired keys, newest first. A revoked key is gone for good and
 * is not listed; an expired one is, so it can be re-issued.
 */
export function agentRows(records: readonly AgentRecord[], locale?: string, now: number = Date.now()): AgentRow[] {
  return records
    .filter(record => !record.revokedAt)
    .slice()
    .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0) || a.label.localeCompare(b.label))
    .map(record => ({
      tokenId: record.tokenId,
      name: record.label,
      access: agentAccessLabel(record),
      created: formatAgentDate(record.createdAt, locale),
      expires: formatAgentDate(record.expiresAt, locale),
      state: agentRowState(record, now),
      graphIds: record.graphIds,
    }))
}

/**
 * Rows in the order the person has been looking at. Keys already on screen
 * keep their places; a key not seen before goes first. A re-issued key takes
 * its predecessor's place because the page swaps the id in `order` first.
 */
export function orderAgentRows(rows: readonly AgentRow[], order: readonly string[]): AgentRow[] {
  const place = new Map(order.map((id, index) => [id, index]))
  const unseen = rows.filter(row => !place.has(row.tokenId))
  const seen = rows
    .filter(row => place.has(row.tokenId))
    .sort((a, b) => place.get(a.tokenId)! - place.get(b.tokenId)!)
  return [...unseen, ...seen]
}

/** How to start the agent bridge: the app's own binary with `--mcp-stdio`. */
export interface AgentLaunchInfo {
  readonly command: string
  readonly args: readonly string[]
  readonly envNames: readonly string[]
  /**
   * The app runs from macOS App Translocation: its path is a random read-only
   * mount that changes on the next launch, so no setup command is printed.
   */
  readonly translocated?: boolean
}

/**
 * Used when the app cannot say where its binary is. It is the default
 * install path of today's bundle (tauri.conf.json productName/mainBinaryName),
 * and the page says to change it if the app lives elsewhere.
 */
export const DEFAULT_LAUNCH_INFO: AgentLaunchInfo = {
  command: '/Applications/Mycl.app/Contents/MacOS/mycl',
  args: ['--mcp-stdio'],
  envNames: ['GARDEN_MCP_TOKEN'],
}

export type AgentHarness = 'claude-code' | 'claude-desktop' | 'codex' | 'cursor' | 'gemini' | 'kimi' | 'lmstudio' | 'other'

export const AGENT_HARNESSES: readonly { readonly id: AgentHarness; readonly label: string }[] = [
  { id: 'claude-code', label: 'Claude Code' },
  { id: 'claude-desktop', label: 'Claude Desktop' },
  { id: 'codex', label: 'Codex' },
  { id: 'cursor', label: 'Cursor' },
  { id: 'gemini', label: 'Gemini CLI' },
  { id: 'kimi', label: 'Kimi Code' },
  { id: 'lmstudio', label: 'LM Studio' },
  { id: 'other', label: 'Other app' },
]

export interface AgentSnippetOptions {
  /**
   * The key replaces an earlier one under the same name (a re-issue). Claude
   * Code refuses `mcp add` for a name it already has, so its command removes
   * the old entry first.
   */
  readonly replace?: boolean
}

/** A server name the harness configs can carry: lowercase, no spaces. */
export function serverName(label: string): string {
  const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return slug ? `mycl-${slug}` : 'mycl'
}

function shellQuote(value: string): string {
  return /^[A-Za-z0-9_./:=@-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`
}

/**
 * Kimi Code shows a tool result's text and then its structuredContent again,
 * so every structured answer reaches the model twice. gardend's stdio bridge
 * drops structuredContent when this is set (mcp_stdio.rs). The house's own
 * Kimi entries set it too (~/.kimi-code/mcp.json, 2026-11-02).
 */
const KIMI_ENV = { GARDEN_MCP_DROP_STRUCTURED: '1' } as const

/** The `mcpServers` JSON block most apps share (Claude Desktop, Cursor, Gemini CLI, Kimi Code). */
function mcpServersJson(name: string, launch: AgentLaunchInfo, env: Record<string, string>, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    mcpServers: {
      [name]: { ...extra, command: launch.command, args: [...launch.args], env },
    },
  }, null, 2)
}

function tomlString(value: string): string {
  return JSON.stringify(value)
}

/** The config to paste into one harness, with the token in it. */
export function agentConfigSnippet(
  harness: AgentHarness,
  label: string,
  token: string,
  launch: AgentLaunchInfo = DEFAULT_LAUNCH_INFO,
  options: AgentSnippetOptions = {},
): string {
  const name = serverName(label)
  const envName = launch.envNames[0] ?? 'GARDEN_MCP_TOKEN'
  switch (harness) {
    case 'claude-code': {
      const add = [
        'claude mcp add',
        name,
        '--scope user',
        `--env ${envName}=${shellQuote(token)}`,
        '--',
        shellQuote(launch.command),
        ...launch.args.map(shellQuote),
      ].join(' ')
      return options.replace ? `claude mcp remove ${name} --scope user\n${add}` : add
    }
    case 'other':
      return [
        `Command: ${launch.command}`,
        `Arguments: ${launch.args.join(' ')}`,
        `Environment variable: ${envName}=${token}`,
      ].join('\n')
    // LM Studio reads Cursor's mcp.json notation (lmstudio.ai/docs/app/mcp).
    case 'claude-desktop':
    case 'gemini':
    case 'lmstudio':
      return mcpServersJson(name, launch, { [envName]: token })
    // Cursor's field table marks `type` required for stdio (cursor.com/docs/context/mcp).
    case 'cursor':
      return mcpServersJson(name, launch, { [envName]: token }, { type: 'stdio' })
    case 'kimi':
      return mcpServersJson(name, launch, { [envName]: token, ...KIMI_ENV })
    case 'codex':
      return [
        `[mcp_servers.${name}]`,
        `command = ${tomlString(launch.command)}`,
        `args = [${launch.args.map(tomlString).join(', ')}]`,
        `env = { ${envName} = ${tomlString(token)} }`,
      ].join('\n')
  }
}

/** Where each harness keeps the snippet, said plainly. */
export function agentConfigHint(harness: AgentHarness): string {
  switch (harness) {
    case 'claude-code': return 'Run this in a terminal.'
    case 'claude-desktop': return 'Add this to claude_desktop_config.json (Settings, Developer, Edit Config), then restart Claude Desktop. If the file already lists other servers, add this entry inside its mcpServers block.'
    case 'codex': return 'Add this to ~/.codex/config.toml, then restart Codex.'
    case 'cursor': return 'Add this to ~/.cursor/mcp.json (or merge the entry into its mcpServers block if the file has one), then turn the server on under Customize in Cursor\'s sidebar.'
    case 'gemini': return 'Add this to ~/.gemini/settings.json (or merge the entry into its mcpServers block if the file has one), then restart Gemini CLI. Type /mcp to check that it is there.'
    case 'kimi': return 'Add this to ~/.kimi-code/mcp.json (or merge the entry into its mcpServers block if the file has one), then restart Kimi Code.'
    case 'lmstudio': return 'In LM Studio (0.3.17 or later), open the Program tab in the right sidebar, choose Install, then Edit mcp.json. Add this entry inside its mcpServers block and save.'
    case 'other': return 'In your agent app\'s MCP settings, add a local (stdio) server with these three pieces.'
  }
}

/** Where a Re-issue confirm or a key card sends the person after a re-issue. */
export function reissueConfirmText(name: string, state: AgentRowState): string {
  return state === 'expired'
    ? `${name} gets a new key. Its old key has already expired, so give the agent the new one.`
    : `${name} gets a new key. Its current key stops working now, so this agent stops working until you give it the new key.`
}

/** What Test connection says, in plain words. */
export type AgentConnectionTest =
  | { readonly ok: true; readonly tools: number }
  | { readonly ok: false; readonly reason: 'refused' | 'unreachable' | 'error' }

export function connectionTestText(result: AgentConnectionTest): string {
  if (result.ok) return `Connected: this key can reach ${result.tools} ${result.tools === 1 ? 'tool' : 'tools'}.`
  switch (result.reason) {
    case 'refused': return 'Mycl did not accept this key.'
    case 'unreachable': return 'Could not reach Mycl. Make sure it is running.'
    case 'error': return 'The test did not finish. Try again.'
  }
}
