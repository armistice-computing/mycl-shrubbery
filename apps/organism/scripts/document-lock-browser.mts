import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer as createNetServer } from 'node:net'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'
import { createServer as createViteServer, type ProxyOptions, type ViteDevServer } from 'vite'
import {
  createGraphAndSeedUxConfig,
  resolveGardendBin,
  spawnGardend,
  type GardendCell,
} from '../src/cell/spawn-gardend.js'
import { LoopbackMcpClient, mcpText } from '../src/cell/loopback-mcp.js'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const graphId = `document-lock-${randomUUID()}`
const title = `Locked Reference ${randomUUID().slice(0, 8)}`
const primaryModifier = process.platform === 'darwin' ? 'Meta' : 'Control'
const require_ = createRequire(import.meta.url)
const nucleusEntry = require_.resolve('@shrubbery/nucleus')
const seedNt = readFileSync(resolve(dirname(nucleusEntry), 'workspace/__generated__/garden-default.ux.nt'), 'utf8')

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`document-lock-browser assertion failed: ${message}`)
}

async function freePort(): Promise<number> {
  const socket = createNetServer()
  await new Promise<void>((resolveListen, reject) => {
    socket.once('error', reject)
    socket.listen(0, '127.0.0.1', resolveListen)
  })
  const address = socket.address()
  assert(address && typeof address === 'object', 'could not reserve a Vite port')
  const port = address.port
  await new Promise<void>((resolveClose, reject) => {
    socket.close(error => error ? reject(error) : resolveClose())
  })
  return port
}

function liveCellProxy(cell: GardendCell): Record<string, ProxyOptions> {
  return {
    '/cell': {
      target: cell.apiUrl,
      changeOrigin: true,
      ws: true,
      rewrite: path => path.replace(/^\/cell/, ''),
      configure(proxy) {
        proxy.on('proxyReq', request => request.setHeader('Authorization', `Bearer ${cell.token}`))
        proxy.on('proxyReqWs', (request: { setHeader(name: string, value: string): void }) => {
          request.setHeader('Authorization', `Bearer ${cell.token}`)
          request.setHeader('Origin', 'http://127.0.0.1')
        })
      },
    },
  }
}

async function waitForLiveShell(page: Page): Promise<void> {
  await page.waitForFunction((expectedGraphId) => {
    const graphInput = document.querySelector<HTMLInputElement>('#cell-graph-id')
    const status = document.querySelector<HTMLElement>('#status')
    return document.body.dataset.organismMode === 'local-cell'
      && graphInput?.value === expectedGraphId
      && status?.classList.contains('ok') === true
      && status.textContent?.includes('LIVE cell read') === true
  }, graphId, { timeout: 60_000 })
}

async function openDocumentMenu(page: Page, documentId: string): Promise<void> {
  await page.locator(`mn-sidebar-panel [data-section-id="documents"] [data-node-id="${documentId}"]`).click({ button: 'right' })
  await page.locator('mn-context-menu[open]').waitFor()
}

async function waitForEditorEditable(page: Page, editable: boolean): Promise<void> {
  try {
    await page.waitForFunction(expected => {
      const host = document.querySelector('sh-editor-host')
      return host?.shadowRoot?.querySelector('.ProseMirror')?.getAttribute('contenteditable') === String(expected)
    }, editable, { timeout: 30_000 })
  } catch (error) {
    const diagnostic = await page.evaluate(() => {
      const host = document.querySelector('sh-editor-host')
      const editor = host?.shadowRoot?.querySelector<HTMLElement>('.ProseMirror')
      return {
        documentId: document.querySelector<HTMLInputElement>('#cell-doc-id')?.value,
        editorExists: Boolean(editor),
        contentEditable: editor?.getAttribute('contenteditable') ?? null,
        editorText: editor?.textContent?.slice(0, 200) ?? null,
        hostText: host?.shadowRoot?.textContent?.slice(0, 500) ?? null,
        sidebarRows: Array.from(document.querySelector('mn-sidebar-panel')?.shadowRoot?.querySelectorAll('[data-node-id]') ?? [])
          .map(row => ({ id: row.getAttribute('data-node-id'), readOnly: row.getAttribute('data-read-only'), text: row.textContent?.slice(0, 80) })),
      }
    })
    throw new Error(`editor did not become contenteditable=${editable}: ${JSON.stringify(diagnostic)}`, { cause: error })
  }
}

const binary = resolveGardendBin()
assert(existsSync(binary), `gardend binary not found at ${binary} (set GARDEN_BIN to override)`)

let cell: GardendCell | null = null
let vite: ViteDevServer | null = null
let browser: Browser | null = null
const pageErrors: string[] = []
const consoleErrors: string[] = []

try {
  cell = await spawnGardend()
  await createGraphAndSeedUxConfig(cell, graphId, seedNt, 'Document Lock Browser Regression')
  const mcp = new LoopbackMcpClient({
    mcpUrl: cell.mcpUrl,
    healthUrl: `${cell.apiUrl}/health`,
    token: cell.token,
    origin: 'http://127.0.0.1',
  })
  const port = Number(process.env.SHRUBBERY_DOCUMENT_LOCK_BROWSER_PORT ?? await freePort())
  vite = await createViteServer({
    root: appDir,
    configFile: false,
    server: { host: '127.0.0.1', port, strictPort: true, hmr: false, proxy: liveCellProxy(cell) },
    logLevel: 'warn',
  })
  await vite.listen()

  browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } })
  const page = await context.newPage()
  page.on('pageerror', error => pageErrors.push(error.stack ?? error.message))
  page.on('console', message => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  await page.route('**/favicon.ico', route => route.fulfill({ status: 204 }))
  await page.goto(`http://127.0.0.1:${port}/?source=cell&graph=${encodeURIComponent(graphId)}`, { waitUntil: 'commit' })
  await waitForLiveShell(page)

  await page.keyboard.press(`${primaryModifier}+KeyN`)
  const input = page.locator('mn-input-dialog[open] input')
  await input.fill(title)
  await input.press('Enter')
  await page.waitForFunction(() => Boolean(document.querySelector<HTMLInputElement>('#cell-doc-id')?.value), undefined, { timeout: 30_000 })
  const documentId = await page.locator('#cell-doc-id').inputValue()
  assert(documentId.length > 0, 'created document id was not selected')
  await page.locator(`mn-sidebar-panel [data-section-id="documents"] [data-node-id="${documentId}"]`).waitFor({ timeout: 30_000 })
  await waitForEditorEditable(page, true)

  const access = async (targetDocumentId: string): Promise<{ readOnly: boolean; derived: boolean; readOnlyOwner: string | null }> => {
    const payload = JSON.parse(mcpText(await mcp.toolsCall('read_document', {
      graphId, documentId: targetDocumentId, format: 'markdown', maxChars: 1,
    }))) as { readOnly: boolean; derived: boolean; readOnlyOwner: string | null }
    return payload
  }
  const waitForAccess = async (readOnly: boolean, targetDocumentId = documentId): Promise<void> => {
    const deadline = Date.now() + 30_000
    let last = await access(targetDocumentId)
    while (last.readOnly !== readOnly && Date.now() < deadline) {
      await new Promise(resolveWait => setTimeout(resolveWait, 100))
      last = await access(targetDocumentId)
    }
    assert(last.readOnly === readOnly && last.derived === false && last.readOnlyOwner === null, `unexpected backend access: ${JSON.stringify(last)}`)
  }

  await openDocumentMenu(page, documentId)
  const menu = page.locator('mn-context-menu')
  assert(await menu.getByRole('menuitem', { name: 'Lock Document', exact: true }).count() === 1, 'Lock Document was not offered')
  assert(await menu.getByRole('menuitem', { name: 'Unlock Document', exact: true }).count() === 0, 'Unlock was offered for an editable document')
  await menu.getByRole('menuitem', { name: 'Lock Document', exact: true }).click()
  await waitForAccess(true)
  await waitForEditorEditable(page, false)

  await page.reload({ waitUntil: 'commit' })
  await waitForLiveShell(page)
  if (await page.locator('#cell-doc-id').inputValue() !== documentId) {
    await page.locator(`mn-sidebar-panel [data-section-id="documents"] [data-node-id="${documentId}"]`).click()
  }
  await waitForAccess(true)
  await waitForEditorEditable(page, false)

  await openDocumentMenu(page, documentId)
  assert(await menu.getByRole('menuitem', { name: 'Unlock Document', exact: true }).count() === 1, 'Unlock Document was not offered after reload')
  assert(await menu.getByRole('menuitem', { name: 'Lock Document', exact: true }).count() === 0, 'Lock was offered for a locked document')
  await menu.getByRole('menuitem', { name: 'Unlock Document', exact: true }).click()
  await waitForAccess(false)
  await waitForEditorEditable(page, true)

  await page.locator('sh-editor-host').evaluate(host => {
    const editor = host.shadowRoot?.querySelector<HTMLElement>('.ProseMirror')
    editor?.focus()
  })
  await page.keyboard.type(' still editable')
  await page.waitForFunction(() => document.querySelector('sh-editor-host')?.shadowRoot
    ?.querySelector('.ProseMirror')?.textContent?.includes('still editable') === true)

  const otherPage = await context.newPage()
  otherPage.on('pageerror', error => pageErrors.push(error.stack ?? error.message))
  otherPage.on('console', message => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  await otherPage.goto(`http://127.0.0.1:${port}/?source=cell&graph=${encodeURIComponent(graphId)}`, { waitUntil: 'commit' })
  await waitForLiveShell(otherPage)
  await otherPage.locator(`mn-sidebar-panel [data-section-id="documents"] [data-node-id="${documentId}"]`).click()
  await waitForEditorEditable(otherPage, true)
  await openDocumentMenu(page, documentId)
  await menu.getByRole('menuitem', { name: 'Lock Document', exact: true }).click()
  await waitForAccess(true)
  await waitForEditorEditable(page, false)
  await waitForEditorEditable(otherPage, false)
  await openDocumentMenu(page, documentId)
  await menu.getByRole('menuitem', { name: 'Unlock Document', exact: true }).click()
  await waitForAccess(false)
  await waitForEditorEditable(page, true)
  await waitForEditorEditable(otherPage, true)
  await otherPage.close()

  const secondaryTitle = `Split Secondary ${randomUUID().slice(0, 8)}`
  await page.keyboard.press(`${primaryModifier}+KeyN`)
  const secondaryInput = page.locator('mn-input-dialog[open] input')
  await secondaryInput.fill(secondaryTitle)
  await secondaryInput.press('Enter')
  await page.waitForFunction(previousId => {
    const current = document.querySelector<HTMLInputElement>('#cell-doc-id')?.value
    return Boolean(current) && current !== previousId
  }, documentId, { timeout: 30_000 })
  const secondaryDocumentId = await page.locator('#cell-doc-id').inputValue()
  assert(secondaryDocumentId && secondaryDocumentId !== documentId, 'secondary document id was not created')

  await page.locator(`mn-sidebar-panel [data-section-id="documents"] [data-node-id="${documentId}"]`).click()
  await waitForEditorEditable(page, true)
  await openDocumentMenu(page, documentId)
  await menu.getByRole('menuitem', { name: 'Lock Document', exact: true }).click()
  await waitForAccess(true)
  await waitForEditorEditable(page, false)
  await page.evaluate(({ graph, primaryId, secondaryId }) => {
    sessionStorage.setItem(`shrubbery:center-panes:v1:${encodeURIComponent(graph)}`, JSON.stringify({
      version: 1,
      graphId: graph,
      state: {
        primary: {
          id: 'center-primary', position: 'primary',
          current: { kind: 'document', graphId: graph, documentId: primaryId, title: primaryId },
          back: [], forward: [],
        },
        secondaryPaneId: 'center-secondary',
        secondary: {
          id: 'center-secondary', position: 'secondary',
          current: { kind: 'document', graphId: graph, documentId: secondaryId, title: secondaryId },
          back: [], forward: [],
        },
        activePaneId: 'center-secondary',
        dividerPercent: 50,
        posture: 'workspace',
      },
    }))
  }, { graph: graphId, primaryId: documentId, secondaryId: secondaryDocumentId })

  await page.reload({ waitUntil: 'commit' })
  await waitForLiveShell(page)
  const paneEditable = async (paneId: string): Promise<string | null> => page.locator(
    `sh-editor-host[data-center-pane-host="${paneId}"]`,
  ).evaluate(host => host.shadowRoot?.querySelector('.ProseMirror')?.getAttribute('contenteditable') ?? null)
  await page.waitForFunction(() => {
    const primary = document.querySelector('sh-editor-host[data-center-pane-host="center-primary"]')
    const secondary = document.querySelector('sh-editor-host[data-center-pane-host="center-secondary"]')
    return primary?.shadowRoot?.querySelector('.ProseMirror')?.getAttribute('contenteditable') === 'false'
      && secondary?.shadowRoot?.querySelector('.ProseMirror')?.getAttribute('contenteditable') === 'true'
  }, undefined, { timeout: 30_000 })
  assert(await paneEditable('center-primary') === 'false', 'locked inactive primary became editable after restore')
  assert(await paneEditable('center-secondary') === 'true', 'active secondary did not remain editable after restore')

  await mcp.toolsCall('create_document', {
    graphId, documentId: 'geist-notes', title: 'Ordinary geist notes',
  })
  await page.locator('mn-sidebar-panel [data-section-id="documents"] [data-node-id="geist-notes"]').waitFor()
  await openDocumentMenu(page, 'geist-notes')
  await menu.getByRole('menuitem', { name: 'Lock Document', exact: true }).click()
  await waitForAccess(true, 'geist-notes')
  await page.waitForFunction(() => {
    const panel = document.querySelector('mn-sidebar-panel') as unknown as {
      sections?: ReadonlyArray<{ id: string; nodes?: ReadonlyArray<{ id: string; readOnly?: boolean }> }>
    }
    return panel.sections?.find(section => section.id === 'documents')?.nodes
      ?.find(node => node.id === 'geist-notes')?.readOnly === true
  }, undefined, { timeout: 30_000 })
  await openDocumentMenu(page, 'geist-notes')
  assert(await menu.getByRole('menuitem', { name: 'Unlock Document', exact: true }).count() === 1, 'ordinary geist-notes lost Unlock after locking')
  await menu.getByRole('menuitem', { name: 'Unlock Document', exact: true }).click()
  await waitForAccess(false, 'geist-notes')

  assert(pageErrors.length === 0, `page errors: ${pageErrors.join('\n')}`)
  assert(consoleErrors.length === 0, `console errors: ${consoleErrors.join('\n')}`)
  process.stdout.write(`${JSON.stringify({
    ok: true,
    backend: 'real-headless-gardend',
    browser: 'chromium',
    lockUnlockSameMcpTool: true,
    editorReadOnlyAndEditable: true,
    reloadPersistence: true,
    typingAfterUnlock: true,
    crossWindowEditability: true,
    splitRestoreAccess: true,
    ordinaryGeistIdRemainsUnlockable: true,
    consoleErrors,
    pageErrors,
  }, null, 2)}\n`)
} finally {
  await browser?.close().catch(() => undefined)
  await vite?.close().catch(() => undefined)
  if (cell) await cell.kill().catch(() => undefined)
}
