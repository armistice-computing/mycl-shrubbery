import { afterEach, describe, expect, it } from 'vitest'
import { isMainShellWindow, shellWindowLabel } from '../shell-window.js'

const root = globalThis as { __TAURI_INTERNALS__?: unknown }

function inWindow(label: string): void {
  root.__TAURI_INTERNALS__ = { metadata: { currentWindow: { label } } }
}

describe('shell window', () => {
  afterEach(() => { delete root.__TAURI_INTERNALS__ })

  it('counts a browser page, with no shell, as the main window', () => {
    expect(shellWindowLabel()).toBeUndefined()
    expect(isMainShellWindow()).toBe(true)
  })

  it('reads the label and offers main-only features only in main', () => {
    inWindow('main')
    expect(isMainShellWindow()).toBe(true)
    for (const label of ['window-1', 'note-3']) {
      inWindow(label)
      expect(shellWindowLabel()).toBe(label)
      expect(isMainShellWindow()).toBe(false)
    }
  })
})
