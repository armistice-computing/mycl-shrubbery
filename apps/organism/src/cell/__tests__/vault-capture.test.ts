import { describe, expect, it } from 'vitest'
import {
  VaultCaptureClient,
  offeredVaultSourceKinds,
  probeVaultSourceKinds,
  vaultStatusFrom,
  type VaultInvoke,
} from '../vault-capture.js'

function recording(responses: Record<string, unknown>) {
  const calls: Array<{ command: string; args?: Record<string, unknown> }> = []
  const invoke = (async (command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args })
    return responses[command]
  }) as VaultInvoke
  return { calls, client: new VaultCaptureClient(invoke) }
}

describe('VaultCaptureClient', () => {
  it('opens the chooser with the graph and the kind, and no path', async () => {
    const { calls, client } = recording({
      select_vault_source: { scanId: 'scan-1', graphId: 'g', state: 'capturing', graphWrites: false },
    })
    expect(await client.select('g', 'zip')).toEqual({ state: 'capturing', scanId: 'scan-1', graphId: 'g' })
    expect(calls).toEqual([{ command: 'select_vault_source', args: { graphId: 'g', kind: 'zip' } }])
  })

  it('reads a cancelled chooser as no scan', async () => {
    const { client } = recording({ select_vault_source: { state: 'cancelled', graphWrites: false } })
    expect(await client.select('g', 'folder')).toEqual({ state: 'cancelled' })
  })

  it('pages the status within the node limit and keeps only well-formed entries', async () => {
    const { calls, client } = recording({
      get_vault_capture_status: {
        state: 'ready',
        expiresAt: 1_800_000_000_000,
        fingerprint: 'fp',
        error: null,
        totalEntries: 2,
        entries: [
          { index: 0, path: 'Notes/a.md', kind: 'note', bytes: 12, sha256: 'x' },
          { index: 1, kind: 'note' },
        ],
        nextOffset: null,
        complete: true,
        graphWrites: false,
      },
    })
    const status = await client.status('g', 'scan-1', 50, 500)
    expect(calls[0]).toEqual({ command: 'get_vault_capture_status', args: { graphId: 'g', scanId: 'scan-1', offset: 50, limit: 50 } })
    expect(status.state).toBe('ready')
    expect(status.entries.map(entry => entry.path)).toEqual(['Notes/a.md'])
    expect(status.complete).toBe(true)
  })

  it('treats an unknown state as failed', async () => {
    const { client } = recording({ get_vault_capture_status: { state: 'sideways' } })
    expect((await client.status('g', 's')).state).toBe('failed')
  })

  it('reports what cancel actually did', async () => {
    const { client } = recording({ cancel_vault_capture: { state: 'failed', cancelled: false } })
    expect(await client.cancel('g', 's')).toEqual({ state: 'failed', cancelled: false })
  })
})

describe('export sources', () => {
  it('offers only what vault_source_kinds names, and only folder and zip without it', async () => {
    const named = (async () => ({ kinds: ['trello', 'onenote-folder', 'nonsense'] })) as VaultInvoke
    expect([...await probeVaultSourceKinds(named)].sort()).toEqual(['folder', 'onenote-folder', 'trello', 'zip'])
    const older = (async () => { throw new Error('Command vault_source_kinds not found') }) as VaultInvoke
    expect([...await probeVaultSourceKinds(older)].sort()).toEqual(['folder', 'zip'])
    expect([...offeredVaultSourceKinds()].sort()).toEqual(['folder', 'zip'])
  })

  it('reads what a conversion found, and nothing for a plain vault', () => {
    const status = vaultStatusFrom({
      state: 'ready',
      totalEntries: 0,
      entries: [],
      conversion: {
        format: 'trello',
        counts: [{ label: 'cards', count: 9 }, { label: '', count: 3 }, { label: 'lists', count: -1 }],
        notes: ['Attachments stay links.', 7],
      },
    })
    expect(status.conversion).toEqual({
      format: 'trello',
      counts: [{ label: 'cards', count: 9 }, { label: 'lists', count: 0 }],
      notes: ['Attachments stay links.'],
    })
    expect(vaultStatusFrom({ state: 'ready' }).conversion).toBeNull()
  })
})

describe('capture refusals', () => {
  it('reads the node’s {code, message} refusal as an Error a person can read', async () => {
    const invoke = (async () => {
      throw { code: 'busy', message: 'Another import or chooser is active. Finish it before choosing again.' }
    }) as VaultInvoke
    const failure = await new VaultCaptureClient(invoke).select('g', 'trello').catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(Error)
    expect((failure as Error).message).toBe('Another import or chooser is active. Finish it before choosing again.')
    expect((failure as { code: string }).code).toBe('busy')
  })

  it('keeps an older build’s bare string as the message', async () => {
    const invoke = (async () => { throw 'capture unavailable' }) as VaultInvoke
    const failure = await new VaultCaptureClient(invoke).status('g', 'scan-1').catch((error: unknown) => error)
    expect((failure as Error).message).toBe('capture unavailable')
  })
})
