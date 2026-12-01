import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { chromium, type Page } from 'playwright'
import { createServer } from 'vite'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const port = Number(process.env.SHRUBBERY_FILE_PANE_BROWSER_PORT ?? 5209)
const headed = process.env.SHRUBBERY_HEADED === '1'
const slowMo = Number(process.env.SHRUBBERY_SLOW_MO ?? (headed ? 100 : 0))

interface HarnessState {
  readonly ready?: boolean
  readonly error?: string | null
  readonly leftExpanded?: boolean
  readonly searchQuery?: string
  readonly sort?: { readonly criterion?: string; readonly direction?: string }
  readonly grouping?: { readonly showFolders?: boolean }
  readonly selectedIds?: readonly string[]
  readonly columnPaths?: Readonly<Record<string, readonly string[]>>
  readonly status?: string
  readonly refreshCount?: number
  readonly drops?: readonly {
    sourceId: string
    sourceIds?: readonly string[]
    targetId: string
    position: string
  }[]
  readonly actions?: readonly {
    action: string
    nodeId?: string
    nodeIds?: readonly string[]
  }[]
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`file-pane-browser-harness assertion failed: ${message}`)
}

async function state(page: Page): Promise<HarnessState> {
  return page.evaluate(() => {
    const bridge = (window as unknown as { __filePaneHarness?: { state: HarnessState } }).__filePaneHarness
    if (!bridge) throw new Error('file-pane harness bridge unavailable')
    return bridge.state
  })
}

async function rowIds(page: Page): Promise<string[]> {
  return page.locator('mn-sidebar-panel [data-node-id]').evaluateAll(rows =>
    rows.map(row => row.getAttribute('data-node-id') ?? ''),
  )
}

const server = await createServer({
  root: appDir,
  configFile: resolve(appDir, 'vite.config.ts'),
  server: { host: '127.0.0.1', port, strictPort: true, hmr: false },
  logLevel: 'warn',
})
await server.listen()

const browser = await chromium.launch({ headless: !headed, slowMo: Number.isFinite(slowMo) ? slowMo : 0 })
const page = await browser.newPage({ viewport: { width: 1280, height: 820 } })
const pageErrors: string[] = []
const consoleErrors: string[] = []
const consoleWarnings: string[] = []
const failedRequests: string[] = []
const badResponses: string[] = []
page.on('pageerror', value => pageErrors.push(value.stack ?? value.message))
page.on('console', value => {
  if (value.type() === 'error') consoleErrors.push(value.text())
  if (value.type() === 'warning') consoleWarnings.push(value.text())
})
page.on('requestfailed', request => failedRequests.push(`${request.method()} ${request.url()} · ${request.failure()?.errorText ?? 'failed'}`))
page.on('response', response => { if (response.status() >= 400) badResponses.push(`${response.status()} ${response.url()}`) })

try {
  await page.goto(`http://127.0.0.1:${port}/file-pane-browser-harness.html`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => {
    const current = (window as unknown as { __filePaneHarness?: { state: HarnessState } }).__filePaneHarness?.state
    return current?.ready === true || Boolean(current?.error)
  })
  const boot = await state(page)
  assert(boot.error == null, `fixture boot failed: ${String(boot.error)}`)

  const pane = page.locator('mn-sidebar-panel')
  await pane.waitFor({ state: 'visible' })
  assert(await page.locator('mn-sidebar-panel [data-file-pane-body="tree"]').count() === 1, 'compact tree was not the initial topology')
  const initialRows = await rowIds(page)
  assert(
    initialRows.join(',') === 'folder-research,folder-a,doc-zeta,doc-alpha,doc-root,tag-parity',
    `initial manual order changed: ${initialRows.join(',')}`,
  )

  await page.locator('mn-sidebar-panel .sort-select').selectOption('alphabetical')
  await page.waitForFunction(() =>
    (window as unknown as { __filePaneHarness?: { state: HarnessState } })
      .__filePaneHarness?.state.sort?.criterion === 'alphabetical')
  const alphabetical = await rowIds(page)
  assert(alphabetical.slice(0, 5).join(',') === 'folder-research,folder-a,doc-alpha,doc-zeta,doc-root', `alphabetical order was ${alphabetical.join(',')}`)

  await page.locator('mn-sidebar-panel [data-node-id="doc-alpha"]').click()
  await page.locator('mn-sidebar-panel [data-node-id="doc-zeta"]').click({ modifiers: ['Meta'] })
  await page.waitForTimeout(100)
  const selected = await state(page)
  assert(selected.selectedIds?.length === 2, `controlled selection was ${selected.selectedIds?.join(',') ?? '(none)'}`)
  assert(await page.locator('mn-sidebar-panel .selection-copy').textContent() === '2 items selected', 'multi-selection feedback was absent')

  await page.locator('mn-sidebar-panel [data-node-id="doc-zeta"]').dragTo(
    page.locator('mn-sidebar-panel [data-node-id="folder-a"]'),
    { targetPosition: { x: 120, y: 14 } },
  )
  await page.waitForFunction(() =>
    (window as unknown as { __filePaneHarness?: { state: HarnessState } })
      .__filePaneHarness?.state.drops?.length === 1)
  const batchDrop = (await state(page)).drops?.[0]
  assert(batchDrop?.sourceId === 'doc-zeta', `drag primary was ${String(batchDrop?.sourceId)}`)
  assert(batchDrop.sourceIds?.join(',') === 'doc-zeta,doc-alpha', `drag batch was ${batchDrop.sourceIds?.join(',') ?? '(none)'}`)
  assert(batchDrop.targetId === 'folder-a' && batchDrop.position === 'inside', 'batch drag did not land inside the target folder')

  await page.locator('mn-sidebar-panel [data-node-id="doc-zeta"]').press('Delete')
  const batchDelete = (await state(page)).actions?.at(-1)
  assert(batchDelete?.action === 'delete', `selected Delete emitted ${String(batchDelete?.action)}`)
  assert(batchDelete.nodeId === 'doc-zeta', `delete primary was ${String(batchDelete.nodeId)}`)
  assert(batchDelete.nodeIds?.join(',') === 'doc-alpha,doc-zeta', `delete batch was ${batchDelete.nodeIds?.join(',') ?? '(none)'}`)

  await page.locator('[data-panel-controls="left"] [data-panel-mode="expanded"]').click()
  await page.waitForFunction(() =>
    (window as unknown as { __filePaneHarness?: { state: HarnessState } })
      .__filePaneHarness?.state.leftExpanded === true)
  assert(await page.locator('mn-sidebar-panel [data-file-pane-body="columns"]').count() === 1, 'expanded pane did not become Miller columns')
  await page.locator('mn-sidebar-panel [data-column-node][data-node-id="folder-research"]').click()
  await page.waitForFunction(() =>
    (window as unknown as { __filePaneHarness?: { state: HarnessState } })
      .__filePaneHarness?.state.columnPaths?.documents?.join(',') === 'folder-research')
  assert(await page.locator('mn-sidebar-panel [data-columns-section="documents"] .column').count() === 2, 'folder path did not add a document column')

  for (const [index, id] of ['folder-a', 'folder-b', 'folder-c', 'folder-d', 'folder-e'].entries()) {
    await page.locator(`mn-sidebar-panel [data-column-node][data-node-id="${id}"]`).click()
    await page.waitForFunction(expectedLength =>
      (window as unknown as { __filePaneHarness?: { state: HarnessState } })
        .__filePaneHarness?.state.columnPaths?.documents?.length === expectedLength, index + 2)
  }
  const movingWindow = await page.locator('mn-sidebar-panel .columns').evaluate(element => {
    const bounds = element.getBoundingClientRect()
    const columns = Array.from(element.querySelectorAll<HTMLElement>('.column')).map(column => {
      const rect = column.getBoundingClientRect()
      return { left: rect.left, right: rect.right, width: rect.width }
    })
    return {
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
      scrollLeft: element.scrollLeft,
      bounds: { left: bounds.left, right: bounds.right },
      columns,
    }
  })
  assert(movingWindow.columns.length === 7, `expected seven real columns, got ${movingWindow.columns.length}`)
  assert(movingWindow.scrollWidth > movingWindow.clientWidth, 'seven columns did not overflow the four-column window')
  assert(movingWindow.scrollLeft > 0, 'the moving window did not scroll left to the newest columns')
  assert(movingWindow.columns[0].right <= movingWindow.bounds.left, 'the oldest column was not pushed fully offscreen left')
  assert(movingWindow.columns.at(-1)!.right <= movingWindow.bounds.right + 1, 'the newest column was not fully visible on the right')
  const expectedWidth = movingWindow.clientWidth / 4
  for (const column of movingWindow.columns) {
    assert(Math.abs(column.width - expectedWidth) <= 1, `column width ${column.width} was not one quarter of the window (${expectedWidth})`)
  }

  await page.locator('mn-sidebar-panel .search-input').fill('alpha')
  await page.waitForFunction(() =>
    document.querySelector('mn-sidebar-panel')?.shadowRoot
      ?.querySelector('[data-file-pane-presentation="search-results"]') != null)
  assert(await page.locator('mn-sidebar-panel [data-file-pane-body="columns"]').count() === 0, 'search failed to supersede columns topology')
  assert((await rowIds(page)).join(',') === 'folder-research,folder-a,doc-alpha', 'search did not preserve only the matching ancestor path')
  await page.locator('mn-sidebar-panel .search-input').fill('')

  await page.evaluate(() => {
    ;(window as unknown as { __filePaneHarness?: { setStatus(status: string): void } })
      .__filePaneHarness?.setStatus('reconnecting')
  })
  await page.locator('mn-sidebar-panel [data-status="reconnecting"]').waitFor()
  await page.locator('mn-sidebar-panel button[aria-label="Refresh files"]').click()
  assert((await state(page)).refreshCount === 1, 'refresh intent did not reach the controlled host')

  await page.evaluate(() => {
    ;(window as unknown as { __filePaneHarness?: { setCapabilities(value: Record<string, boolean>): void } })
      .__filePaneHarness?.setCapabilities({ refresh: true, sort: true, group: true, multiSelect: true })
  })
  assert(await page.locator('mn-sidebar-panel button[aria-label="New document"]').count() === 0, 'strict capabilities exposed an unavailable create action')
  assert(await page.locator('mn-sidebar-panel [data-node-id="doc-alpha"]').getAttribute('draggable') === 'false', 'strict capabilities exposed drag/drop')

  await page.locator('[data-panel-controls="left"] [data-panel-mode="normal"]').click()
  await page.setViewportSize({ width: 820, height: 720 })
  await page.waitForFunction(() =>
    (window as unknown as { __filePaneHarness?: { state: HarnessState } })
      .__filePaneHarness?.state.leftExpanded === false)
  const compactRect = await pane.boundingBox()
  assert(compactRect && compactRect.width >= 180 && compactRect.height > 500, `compact pane geometry was ${JSON.stringify(compactRect)}`)
  await page.locator('mn-sidebar-panel .sort-select').selectOption('connectivity')
  assert((await state(page)).sort?.criterion === 'connectivity', 'compact control was not pointer-operable')

  const unexpectedWarnings = consoleWarnings.filter(value => !value.includes('Lit is in dev mode'))
  assert(pageErrors.length === 0, `page errors:\n${pageErrors.join('\n')}`)
  assert(consoleErrors.length === 0, `console errors:\n${consoleErrors.join('\n')}`)
  assert(unexpectedWarnings.length === 0, `unexpected warnings:\n${unexpectedWarnings.join('\n')}`)
  assert(failedRequests.length === 0, `failed requests:\n${failedRequests.join('\n')}`)
  assert(badResponses.length === 0, `HTTP errors:\n${badResponses.join('\n')}`)

  process.stdout.write(`${JSON.stringify({
    ok: true,
    browser: 'chromium',
    headed,
    treeColumnsSearchTopologies: true,
    sortGroupingSelectionAndPathIntents: true,
    operationalAndCapabilityTruth: true,
    desktopAndCompact: true,
    fourColumnMovingWindow: true,
    multiSelectBatchDragAndDeleteIntents: true,
    consoleErrors,
    pageErrors,
    unexpectedWarnings,
    failedRequests,
    badResponses,
  }, null, 2)}\n`)
} finally {
  await page.close().catch(() => undefined)
  await browser.close().catch(() => undefined)
  await server.close()
}
