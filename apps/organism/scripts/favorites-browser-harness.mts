import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { chromium, type Page } from 'playwright'
import { createServer } from 'vite'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const requestedPort = Number(process.env.SHRUBBERY_FAVORITES_BROWSER_PORT ?? 0)
const graphId = process.env.SHRUBBERY_FAVORITES_GRAPH_ID ?? 'default_x1'
let firstDocumentId = ''
let secondDocumentId = ''

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`favorites-browser-harness assertion failed: ${message}`)
}

async function waitForWorkspace(page: Page): Promise<void> {
  await page.locator('mn-sidebar-panel').waitFor({ timeout: 60_000 })
  await page.locator('mn-sidebar-panel [data-section-id="documents"] [data-kind="document"]').first().waitFor({ timeout: 60_000 })
}

async function favoriteIds(page: Page): Promise<string[]> {
  return page.locator('mn-sidebar-panel [data-section-id="favorites"] [data-node-id]').evaluateAll(rows =>
    rows.map(row => row.getAttribute('data-node-id') ?? ''),
  )
}

async function waitForFavoriteIds(page: Page, expected: readonly string[]): Promise<void> {
  try {
    await page.waitForFunction(ids => JSON.stringify(Array.from(
      document.querySelector('mn-sidebar-panel')?.shadowRoot?.querySelectorAll('[data-section-id="favorites"] [data-node-id]') ?? [],
      row => row.getAttribute('data-node-id'),
    )) === JSON.stringify(ids), expected)
  } catch (error) {
    const observed = await favoriteIds(page)
    const durable = await page.evaluate(() => Object.keys(localStorage)
      .filter(key => key.endsWith(':favorites'))
      .map(key => localStorage.getItem(key)))
    throw new Error(`favorite ids did not settle at ${JSON.stringify(expected)}: ui ${JSON.stringify(observed)}, durable ${JSON.stringify(durable)}`, { cause: error })
  }
}

async function favoriteAction(page: Page, sectionId: string, documentId: string, action: string): Promise<void> {
  await page.locator(`mn-sidebar-panel [data-section-id="${sectionId}"] [data-node-id="${documentId}"]`)
    .click({ button: 'right' })
  const menu = page.locator('mn-context-menu')
  const item = menu.getByRole('menuitem', { name: action, exact: true })
  try {
    await item.waitFor({ timeout: 3_000 })
  } catch (error) {
    const diagnostic = await menu.evaluate(element => ({
      open: element.hasAttribute('open'),
      items: (element as HTMLElement & { items?: unknown }).items ?? null,
      text: element.shadowRoot?.textContent ?? '',
    }))
    throw new Error(`context menu did not offer ${action}: ${JSON.stringify(diagnostic)}`, { cause: error })
  }
  await item.click()
  await page.waitForFunction(() => document.querySelector('mn-context-menu')?.hasAttribute('open') === false)
}

const server = await createServer({
  root: appDir,
  configFile: resolve(appDir, 'vite.config.ts'),
  server: { host: '127.0.0.1', port: requestedPort, strictPort: requestedPort !== 0, hmr: false },
  logLevel: 'warn',
})
await server.listen()
const address = server.httpServer?.address()
const port = typeof address === 'object' && address ? address.port : requestedPort
if (!port) throw new Error('Favorites browser harness could not resolve its Vite port')

const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await context.newPage()
const pageErrors: string[] = []
const consoleErrors: string[] = []
page.on('pageerror', error => pageErrors.push(error.stack ?? error.message))
page.on('console', message => {
  if (message.type() === 'error') consoleErrors.push(message.text())
})

try {
  await page.goto(`http://127.0.0.1:${port}/g/${graphId}`, { waitUntil: 'commit' })
  await waitForWorkspace(page)
  const documentIds = await page.locator('mn-sidebar-panel [data-section-id="documents"] [data-kind="document"]').evaluateAll(rows =>
    [...new Set(rows.map(row => row.getAttribute('data-node-id') ?? '').filter(Boolean))],
  )
  assert(documentIds.length >= 2, 'the live graph needs at least two documents for this harness')
  firstDocumentId = documentIds[0]
  secondDocumentId = documentIds[1]
  assert(await page.locator('mn-sidebar-panel [data-section-id="favorites"]').count() === 0, 'Favorites appeared before the first favorite')

  await favoriteAction(page, 'documents', firstDocumentId, 'Add to Favorites')
  await page.locator('mn-sidebar-panel [data-section-id="favorites"]').waitFor()
  assert((await favoriteIds(page)).join(',') === firstDocumentId, 'the first favorite did not appear')

  await favoriteAction(page, 'documents', secondDocumentId, 'Add to Favorites')
  const addedOrder = `${firstDocumentId},${secondDocumentId}`
  await waitForFavoriteIds(page, [firstDocumentId, secondDocumentId])
  assert((await favoriteIds(page)).join(',') === addedOrder, 'Favorites did not preserve insertion order')
  await page.locator('mn-sidebar-panel .sort-select').selectOption('alphabetical')
  assert((await favoriteIds(page)).join(',') === addedOrder, 'file sorting reordered Favorites')

  const durable = await page.evaluate(() => Object.keys(localStorage)
    .filter(key => key.endsWith(':favorites'))
    .map(key => JSON.parse(localStorage.getItem(key) ?? '[]') as string[]))
  assert(durable.length === 1 && durable[0].join(',') === addedOrder, `durable favorites were ${JSON.stringify(durable)}`)

  await page.locator(`mn-sidebar-panel [data-section-id="favorites"] [data-node-id="${secondDocumentId}"]`).click()
  await page.locator('sh-editor-host .ProseMirror').waitFor({ timeout: 30_000 })

  await page.reload({ waitUntil: 'commit' })
  await waitForWorkspace(page)
  assert((await favoriteIds(page)).join(',') === addedOrder, 'Favorites did not survive reload')

  const favoritesHeader = page.locator('mn-sidebar-panel [data-section-id="favorites"] .section-header')
  await favoritesHeader.click()
  assert(await page.locator('mn-sidebar-panel [data-section-id="favorites"] .section-body').getAttribute('hidden') !== null, 'Favorites did not collapse')
  await favoritesHeader.click()
  assert(await page.locator('mn-sidebar-panel [data-section-id="favorites"] .section-body').getAttribute('hidden') === null, 'Favorites did not expand')

  await favoriteAction(page, 'documents', firstDocumentId, 'Remove from Favorites')
  await waitForFavoriteIds(page, [secondDocumentId])
  assert((await favoriteIds(page)).join(',') === secondDocumentId, 'removing one favorite removed the wrong row')
  await page.reload({ waitUntil: 'commit' })
  await waitForWorkspace(page)
  assert((await favoriteIds(page)).join(',') === secondDocumentId, 'removed favorite returned after reload')

  await favoriteAction(page, 'favorites', secondDocumentId, 'Remove from Favorites')
  await waitForFavoriteIds(page, [])
  assert(await page.locator('mn-sidebar-panel [data-section-id="favorites"]').count() === 0, 'empty Favorites section remained visible')
  await page.reload({ waitUntil: 'commit' })
  await waitForWorkspace(page)
  assert(await page.locator('mn-sidebar-panel [data-section-id="favorites"]').count() === 0, 'empty Favorites section returned after reload')

  const secondPage = await context.newPage()
  await secondPage.goto(`http://127.0.0.1:${port}/g/${graphId}`, { waitUntil: 'commit' })
  await waitForWorkspace(secondPage)
  await Promise.all([
    favoriteAction(page, 'documents', firstDocumentId, 'Add to Favorites'),
    favoriteAction(secondPage, 'documents', secondDocumentId, 'Add to Favorites'),
  ])
  await page.waitForFunction(({ first, second }) => {
    const ids = Array.from(document.querySelector('mn-sidebar-panel')?.shadowRoot?.querySelectorAll('[data-section-id="favorites"] [data-node-id]') ?? [])
      .map(row => row.getAttribute('data-node-id'))
    return ids.includes(first) && ids.includes(second)
  }, { first: firstDocumentId, second: secondDocumentId })
  const concurrentDurable = await page.evaluate(() => Object.keys(localStorage)
    .filter(key => key.endsWith(':favorites'))
    .flatMap(key => JSON.parse(localStorage.getItem(key) ?? '[]') as string[]))
  assert([...concurrentDurable].sort().join(',') === [firstDocumentId, secondDocumentId].sort().join(','), `concurrent favorites lost a write: ${concurrentDurable.join(',')}`)
  await secondPage.close()

  assert(pageErrors.length === 0, `page errors: ${pageErrors.join('\n')}`)
  assert(consoleErrors.length === 0, `console errors: ${consoleErrors.join('\n')}`)
  process.stdout.write(`${JSON.stringify({
    ok: true,
    browser: 'chromium',
    contextMenuAddRemove: true,
    flatInsertionOrder: true,
    perGraphDurableStorage: true,
    reloadPersistence: true,
    collapseAndOpen: true,
    emptySectionHidden: true,
    concurrentWindowWrites: true,
    consoleErrors,
    pageErrors,
  }, null, 2)}\n`)
} finally {
  await context.close().catch(() => undefined)
  await browser.close().catch(() => undefined)
  await server.close()
}
