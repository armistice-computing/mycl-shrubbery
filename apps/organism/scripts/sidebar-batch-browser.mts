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
const graphId = `sidebar-batch-${randomUUID()}`
const primaryModifier = process.platform === 'darwin' ? 'Meta' : 'Control'
const require_ = createRequire(import.meta.url)
const nucleusEntry = require_.resolve('@shrubbery/nucleus')
const seedNt = readFileSync(resolve(dirname(nucleusEntry), 'workspace/__generated__/garden-default.ux.nt'), 'utf8')
const moveIds = ['batch-move-a', 'batch-move-b']
const deleteIds = ['batch-delete-a', 'batch-delete-b']
const targetFolderId = 'batch-target'

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`sidebar-batch-browser assertion failed: ${message}`)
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
  await page.waitForFunction(expectedGraphId => {
    const graphInput = document.querySelector<HTMLInputElement>('#cell-graph-id')
    const status = document.querySelector<HTMLElement>('#status')
    return document.body.dataset.organismMode === 'local-cell'
      && graphInput?.value === expectedGraphId
      && status?.classList.contains('ok') === true
      && status.textContent?.includes('LIVE cell read') === true
  }, graphId, { timeout: 60_000 })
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
  await createGraphAndSeedUxConfig(cell, graphId, seedNt, 'Sidebar Batch Browser Regression')
  const mcp = new LoopbackMcpClient({
    mcpUrl: cell.mcpUrl,
    healthUrl: `${cell.apiUrl}/health`,
    token: cell.token,
    origin: 'http://127.0.0.1',
  })
  await mcp.toolsCall('create_folder', {
    graphId,
    folderId: targetFolderId,
    name: 'Batch target',
    section: 'documents',
  })
  for (const [index, documentId] of [...moveIds, ...deleteIds].entries()) {
    await mcp.toolsCall('create_document', {
      graphId,
      documentId,
      title: documentId,
      parentId: null,
      order: index + 1,
    })
  }

  const workspaceDocumentIds = async (folderId?: string): Promise<string[]> => {
    const payload = JSON.parse(mcpText(await mcp.toolsCall('get_workspace', {
      graphId,
      depth: 1,
      ...(folderId ? { folderId } : {}),
    }))) as { documents?: readonly { id: string }[] }
    return payload.documents?.map(document => document.id) ?? []
  }
  const waitForDocuments = async (expected: readonly string[], folderId: string | undefined, present: boolean): Promise<void> => {
    const deadline = Date.now() + 30_000
    let current: string[] = []
    while (Date.now() < deadline) {
      current = await workspaceDocumentIds(folderId)
      if (expected.every(id => current.includes(id) === present)) return
      await new Promise(resolveWait => setTimeout(resolveWait, 100))
    }
    throw new Error(`workspace did not reach expected=${expected.join(',')} present=${present} folder=${folderId ?? 'root'}; actual=${current.join(',')}`)
  }

  const port = Number(process.env.SHRUBBERY_SIDEBAR_BATCH_BROWSER_PORT ?? await freePort())
  vite = await createViteServer({
    root: appDir,
    configFile: false,
    server: { host: '127.0.0.1', port, strictPort: true, hmr: false, proxy: liveCellProxy(cell) },
    logLevel: 'warn',
  })
  await vite.listen()

  browser = await chromium.launch({ headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
  page.on('pageerror', error => pageErrors.push(error.stack ?? error.message))
  page.on('console', message => {
    if (message.type() === 'error') consoleErrors.push(`${message.text()} ${message.location().url}`)
  })
  await page.route('**/favicon.ico', route => route.fulfill({ status: 204 }))
  await page.goto(`http://127.0.0.1:${port}/?source=cell&graph=${encodeURIComponent(graphId)}`, { waitUntil: 'commit' })
  await waitForLiveShell(page)

  const row = (documentId: string) => page.locator(
    `mn-sidebar-panel [data-section-id="documents"] [data-node-id="${documentId}"]`,
  )
  await row(moveIds[0]).click()
  await row(moveIds[1]).click({ modifiers: [primaryModifier] })
  assert(await page.locator('mn-sidebar-panel .selection-copy').textContent() === '2 items selected', 'move selection did not contain two documents')
  await row(moveIds[1]).dragTo(row(targetFolderId), { targetPosition: { x: 120, y: 14 } })
  await waitForDocuments(moveIds, targetFolderId, true)
  await waitForDocuments(moveIds, undefined, false)
  await row(moveIds[0]).waitFor({ state: 'visible' })
  await row(moveIds[1]).waitFor({ state: 'visible' })

  await row(deleteIds[0]).click()
  await row(deleteIds[1]).click({ modifiers: [primaryModifier] })
  await row(deleteIds[1]).click({ button: 'right' })
  const menu = page.locator('mn-context-menu[open]')
  await menu.waitFor()
  await menu.getByRole('menuitem', { name: 'Delete Document', exact: true }).click()
  const confirmation = page.locator('mn-confirmation-dialog[open]')
  await confirmation.waitFor()
  const confirmationCopy = await confirmation.evaluate(element => ({
    title: (element as HTMLElement & { title?: string }).title,
    message: (element as HTMLElement & { message?: string }).message,
  }))
  assert(confirmationCopy.title === 'Delete 2 Documents', `confirmation title was ${String(confirmationCopy.title)}`)
  assert(confirmationCopy.message?.includes('2 selected documents') === true, `confirmation message was ${String(confirmationCopy.message)}`)
  await confirmation.evaluate(element => {
    element.shadowRoot?.querySelector<HTMLButtonElement>('.confirm-button')?.click()
  })
  await waitForDocuments(deleteIds, undefined, false)
  await row(deleteIds[0]).waitFor({ state: 'detached', timeout: 30_000 })
  await row(deleteIds[1]).waitFor({ state: 'detached', timeout: 30_000 })
  await page.locator('mn-sidebar-panel .selection-bar').waitFor({ state: 'detached', timeout: 30_000 })
  assert((await workspaceDocumentIds(targetFolderId)).filter(id => moveIds.includes(id)).length === 2, 'batch delete touched the moved documents')

  assert(pageErrors.length === 0, `page errors: ${pageErrors.join('\n')}`)
  const deletionChannelErrors = consoleErrors.filter(message =>
    message.includes('404')
    && message.includes('/cell/hocuspocus/docs/')
    && deleteIds.some(documentId => message.includes(documentId)),
  )
  const unexpectedConsoleErrors = consoleErrors.filter(message => !deletionChannelErrors.includes(message))
  assert(unexpectedConsoleErrors.length === 0, `console errors: ${unexpectedConsoleErrors.join('\n')}`)
  process.stdout.write(`${JSON.stringify({
    ok: true,
    backend: 'real-headless-gardend',
    browser: 'chromium',
    batchDragMovedBothDocuments: true,
    batchDeleteRemovedBothDocuments: true,
    unrelatedDocumentsSurvived: true,
    deletionChannelErrors: deletionChannelErrors.length,
    unexpectedConsoleErrors,
    pageErrors,
  }, null, 2)}\n`)
} finally {
  await browser?.close().catch(() => undefined)
  await vite?.close().catch(() => undefined)
  if (cell) await cell.kill().catch(() => undefined)
}
