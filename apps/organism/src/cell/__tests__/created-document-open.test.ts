import { describe, expect, it } from 'vitest'
import { openCreatedDocumentBeforeRefresh } from '../sidebar-mutations.js'

describe('acknowledged document opening', () => {
  it('opens before a slow projection refresh finishes', async () => {
    const events: string[] = []
    let finish!: (value: boolean) => void
    const refreshed = new Promise<boolean>(resolve => { finish = resolve })
    const pending = openCreatedDocumentBeforeRefresh({
      isCurrent: () => true,
      shouldOpen: () => true,
      open: async () => { events.push('open') },
      refresh: () => { events.push('refresh'); return refreshed },
    })
    await Promise.resolve()
    expect(events).toEqual(['open', 'refresh'])
    finish(true)
    await pending
  })

  it('does not open or refresh a departed graph', async () => {
    const events: string[] = []
    await expect(openCreatedDocumentBeforeRefresh({
      isCurrent: () => false,
      shouldOpen: () => true,
      open: async () => { events.push('open') },
      refresh: async () => { events.push('refresh'); return true },
    })).rejects.toThrow('graph changed')
    expect(events).toEqual([])
  })

  it('refreshes without stealing a newer navigation', async () => {
    const events: string[] = []
    await openCreatedDocumentBeforeRefresh({
      isCurrent: () => true,
      shouldOpen: () => false,
      open: async () => { events.push('open') },
      refresh: async () => { events.push('refresh'); return true },
    })
    expect(events).toEqual(['refresh'])
  })

  it('does not refresh if the graph changes during opening', async () => {
    let current = true
    let refreshes = 0
    await expect(openCreatedDocumentBeforeRefresh({
      isCurrent: () => current,
      shouldOpen: () => true,
      open: async () => { current = false },
      refresh: async () => { refreshes++; return true },
    })).rejects.toThrow('graph changed')
    expect(refreshes).toBe(0)
  })

  it('reports refresh failure after opening, without retrying creation', async () => {
    let opens = 0
    await expect(openCreatedDocumentBeforeRefresh({
      isCurrent: () => true,
      shouldOpen: () => true,
      open: async () => { opens++ },
      refresh: async () => false,
    })).rejects.toThrow('file list')
    expect(opens).toBe(1)
  })
})
