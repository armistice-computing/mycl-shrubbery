/**
 * Which desktop window this page is in.
 *
 * The shell can open more than one window (`open_window`): `main`, plus
 * `window-N` and `note-N`. The terminal and the vault import answer only in
 * `main` (garden terminal_commands.rs, vault_native.rs), so the other windows
 * do not offer them. In a browser there is no shell and no label: the page
 * counts as the main window.
 */

/** This webview's window label, from Tauri's page metadata, or undefined outside the shell. */
export function shellWindowLabel(): string | undefined {
  const label = (globalThis as {
    __TAURI_INTERNALS__?: { metadata?: { currentWindow?: { label?: unknown } } }
  }).__TAURI_INTERNALS__?.metadata?.currentWindow?.label
  return typeof label === 'string' ? label : undefined
}

/** Whether this page may offer the main-window-only features: the terminal and the vault import. */
export function isMainShellWindow(): boolean {
  const label = shellWindowLabel()
  return label === undefined || label === 'main'
}
