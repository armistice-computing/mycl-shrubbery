import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'
import { chromium, type Page } from 'playwright'
import { createServer } from 'vite'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const requestedPort = Number(process.env.SHRUBBERY_EDITOR_MATERIAL_BROWSER_PORT ?? 0)
const artifactDir = process.env.SHRUBBERY_ARTIFACT_DIR ?? '/private/tmp'

await mkdir(artifactDir, { recursive: true })

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`editor-material-browser-harness assertion failed: ${message}`)
}

async function waitForSettings(page: Page): Promise<void> {
  await page.waitForFunction(() => window.__settingsHarness?.state.ready === true || Boolean(window.__settingsHarness?.state.error), undefined, { timeout: 60_000 })
  assert(await page.evaluate(() => window.__settingsHarness?.state.error == null), 'settings boot failed')
}

async function waitForWorkspace(page: Page): Promise<void> {
  await page.waitForFunction(() => window.__organism?.state.ready === true || Boolean(window.__organism?.state.error), undefined, { timeout: 60_000 })
  assert(await page.evaluate(() => window.__organism?.state.error == null), 'workspace boot failed')
}

async function applyWorkspaceSkin(page: Page, skin: 'risograph' | 'vesper', theme: 'light' | 'dark'): Promise<void> {
  await page.evaluate(({ skin: nextSkin, theme: nextTheme }) => {
    for (const target of [document.documentElement, document.body]) {
      target.dataset.skin = nextSkin
      target.dataset.theme = nextTheme
    }
    for (const bar of document.querySelectorAll<HTMLElement & { activeSkin?: string }>('mn-top-bar, mn-app-bar')) {
      bar.activeSkin = nextSkin
    }
  }, { skin, theme })
  await page.waitForTimeout(360)
}

async function openArchitecture(page: Page): Promise<void> {
  await page.locator('mn-sidebar-panel [data-node-id="architecture"]').click()
  await page.waitForFunction(() => window.__organism?.state.activeDocumentId === 'architecture')
  await page.locator('sh-editor-host').waitFor({ state: 'visible' })
}

async function editorSurface(page: Page): Promise<Record<string, string>> {
  return page.locator('sh-editor-host').evaluate(host => {
    const mount = host.shadowRoot?.querySelector<HTMLElement>('.editor-mount')
    const editor = host.shadowRoot?.querySelector<HTMLElement>('.ProseMirror')
    if (!mount || !editor) throw new Error('live editor surface nodes are missing')
    const mountStyle = getComputedStyle(mount)
    const editorStyle = getComputedStyle(editor)
    return {
      rootMaterial: document.documentElement.dataset.editorMaterial ?? 'continuous',
      hostMaterial: host.getAttribute('editor-material') ?? 'continuous',
      mountBackground: mountStyle.backgroundColor,
      editorBackground: editorStyle.backgroundColor,
      borderTopWidth: editorStyle.borderTopWidth,
      boxShadow: editorStyle.boxShadow,
      text: editor.textContent ?? '',
    }
  })
}

async function appendThroughPointerCaret(page: Page, expectedHeading: string, suffix: string): Promise<void> {
  await page.waitForFunction(heading => document.querySelector('sh-editor-host')?.shadowRoot
    ?.querySelector<HTMLElement>('.ProseMirror h1')?.textContent === heading, expectedHeading)
  const before = await page.locator('sh-editor-host').evaluate(host => {
    const editor = host.shadowRoot?.querySelector<HTMLElement>('.ProseMirror')
    const heading = editor?.querySelector<HTMLElement>('h1')
    const paragraph = editor?.querySelector<HTMLElement>(':scope > p:last-of-type')
    if (!editor || !heading || !paragraph) throw new Error('pointer-caret proof nodes are missing')
    return { heading: heading.textContent ?? '', paragraph: paragraph.textContent ?? '' }
  })
  const clickPoint = await page.locator('sh-editor-host').evaluate(host => {
    const paragraph = host.shadowRoot?.querySelector<HTMLElement>('.ProseMirror > p:last-of-type')
    if (!paragraph) throw new Error('pointer-caret paragraph disappeared')
    const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT)
    let lastText: Text | null = null
    let next = walker.nextNode()
    while (next) {
      if ((next.textContent ?? '').length > 0 && !next.parentElement?.closest('[contenteditable="false"]')) lastText = next as Text
      next = walker.nextNode()
    }
    if (!lastText?.textContent) throw new Error('pointer-caret paragraph has no text')
    const range = document.createRange()
    range.setStart(lastText, lastText.textContent.length - 1)
    range.setEnd(lastText, lastText.textContent.length)
    const rect = Array.from(range.getClientRects()).at(-1)
    if (!rect) throw new Error('pointer-caret final glyph has no layout rectangle')
    return { x: rect.right - 0.5, y: rect.top + (rect.height / 2) }
  })
  await page.mouse.click(clickPoint.x, clickPoint.y)
  await page.keyboard.type(suffix)
  await page.waitForFunction(({ heading, paragraphText, appended }) => {
    const editor = document.querySelector('sh-editor-host')?.shadowRoot?.querySelector<HTMLElement>('.ProseMirror')
    const currentHeading = editor?.querySelector<HTMLElement>('h1')?.textContent ?? ''
    const currentParagraph = editor?.querySelector<HTMLElement>(':scope > p:last-of-type')?.textContent ?? ''
    return currentHeading === heading && currentParagraph === `${paragraphText}${appended}`
  }, { heading: before.heading, paragraphText: before.paragraph, appended: suffix })
}

interface EmptyBlockSnapshot {
  readonly id: string
  readonly focused: boolean
  readonly height: number
  readonly lineHeight: string
  readonly paddingTop: string
  readonly borderBottomWidth: string
  readonly markerLeft: string
  readonly markerWidth: string
  readonly markerHeight: string
}

async function emptyBlocks(page: Page): Promise<EmptyBlockSnapshot[]> {
  return page.locator('sh-editor-host').evaluate(host => {
    const blocks = Array.from(host.shadowRoot?.querySelectorAll<HTMLElement>('.ProseMirror > p[data-block-empty]') ?? [])
    return blocks.map(block => ({
      id: block.getAttribute('data-block-id') ?? '',
      focused: block.hasAttribute('data-block-focused'),
      height: block.getBoundingClientRect().height,
      lineHeight: getComputedStyle(block).lineHeight,
      paddingTop: getComputedStyle(block).paddingTop,
      borderBottomWidth: getComputedStyle(block).borderBottomWidth,
      markerLeft: getComputedStyle(block, '::before').left,
      markerWidth: getComputedStyle(block, '::before').width,
      markerHeight: getComputedStyle(block, '::before').height,
    }))
  })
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
if (!port) throw new Error('Editor-material browser harness could not resolve its Vite port')

const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ viewport: { width: 1800, height: 1100 } })
const page = await context.newPage()
const pageErrors: string[] = []
const consoleErrors: string[] = []
page.on('pageerror', error => pageErrors.push(error.stack ?? error.message))
page.on('console', message => {
  if (message.type() === 'error') consoleErrors.push(message.text())
})

try {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('editor-material-legacy-seeded')) {
      localStorage.setItem('shrubbery.organism.settings.v1', JSON.stringify({ editorMaterial: 'classic-word' }))
      sessionStorage.setItem('editor-material-legacy-seeded', '1')
    }
  })
  await page.goto(`http://127.0.0.1:${port}/settings-browser-harness.html`, { waitUntil: 'domcontentloaded' })
  await waitForSettings(page)
  const settings = page.locator('mn-settings-page')
  await settings.getByRole('button', { name: 'Appearance', exact: true }).click()
  const materialSelect = settings.getByLabel('Editor layout', { exact: true })
  assert(await materialSelect.inputValue() === 'default', 'Editor layout did not start at Default')
  assert(await page.evaluate(() => document.documentElement.dataset.editorMaterial === 'continuous'),
    'a legacy physical-page value did not resolve to Continuous on Mycl')
  assert(await materialSelect.locator('option').evaluateAll(options => options.map(option => (option as HTMLOptionElement).value)).then(values => values.join('|')) === 'default|continuous',
    'Mycl offers a no-op Discrete option')
  await settings.getByLabel('Skin', { exact: true }).selectOption('risograph')
  await page.waitForFunction(() => document.documentElement.dataset.editorMaterial === 'discrete')
  assert(await materialSelect.locator('option').evaluateAll(options => options.map(option => (option as HTMLOptionElement).value)).then(values => values.join('|')) === 'default|continuous|discrete',
    'Risograph does not offer its real Discrete option')

  await page.goto(`http://127.0.0.1:${port}/browser-harness.html`, { waitUntil: 'commit' })
  await waitForWorkspace(page)
  await openArchitecture(page)
  const markerLeftOffsets = await page.locator('sh-editor-host').evaluate(host => {
    const heading = host.shadowRoot?.querySelector<HTMLElement>('.ProseMirror > h1')
    const paragraph = host.shadowRoot?.querySelector<HTMLElement>('.ProseMirror > p')
    if (!heading || !paragraph) throw new Error('marker alignment elements are missing')
    return {
      heading: getComputedStyle(heading, '::before').left,
      paragraph: getComputedStyle(paragraph, '::before').left,
    }
  })
  assert(markerLeftOffsets.heading === '8px' && markerLeftOffsets.paragraph === '8px',
    `heading and paragraph markers are not left-aligned: ${JSON.stringify(markerLeftOffsets)}`)
  await applyWorkspaceSkin(page, 'risograph', 'light')
  const discrete = await editorSurface(page)
  assert(discrete.rootMaterial === 'discrete' && discrete.hostMaterial === 'discrete', 'Discrete did not cross the shadow boundary')
  assert(discrete.mountBackground !== discrete.editorBackground, `Discrete collapsed the editor and surrounding canvas: ${JSON.stringify(discrete)}`)
  assert(discrete.editorBackground !== 'rgb(255, 253, 248)', 'Discrete became a physical white sheet')
  assert(discrete.borderTopWidth === '0px' && discrete.boxShadow === 'none', 'Discrete acquired physical-page framing')
  await page.screenshot({ path: `${artifactDir}/shrubbery-art-discrete-light.png`, fullPage: false })

  await applyWorkspaceSkin(page, 'risograph', 'dark')
  const dark = await editorSurface(page)
  assert(dark.mountBackground !== dark.editorBackground, 'dark Discrete collapsed its surfaces')
  assert(dark.editorBackground !== 'rgb(255, 253, 248)', 'dark Discrete became a white sheet')
  assert(dark.text.includes('Architecture') && dark.text.includes('Y.Doc room'), 'Discrete lost document content in dark mode')
  await page.screenshot({ path: `${artifactDir}/shrubbery-art-discrete-dark.png`, fullPage: false })

  await page.locator('mn-sidebar-panel [data-node-id="research-notes"]').click()
  await page.waitForFunction(() => window.__organism?.state.activeDocumentId === 'research-notes')
  await appendThroughPointerCaret(page, 'Research Notes', ' Discrete remains editable.')

  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('After one rest.')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('After two rests.')
  await page.waitForFunction(() => {
    const host = document.querySelector('sh-editor-host')
    return (host?.shadowRoot?.querySelectorAll('.ProseMirror > p[data-block-empty]').length ?? 0) >= 3
  })
  const resting = (await emptyBlocks(page)).slice(-3)
  assert(resting.length === 3, `expected three blank paragraphs, got ${resting.length}`)
  for (const block of resting) {
    assert(block.lineHeight === '10px' && block.paddingTop === '0px', `blank paragraph did not rest: ${JSON.stringify(block)}`)
    assert(block.markerLeft === '8px' && block.markerWidth === '5px' && block.markerHeight === '2px', `blank marker was not a left-aligned dash: ${JSON.stringify(block)}`)
  }
  assert(resting.map(block => block.borderBottomWidth).join('|') === '4px|2px|4px',
    `consecutive-blank spacing was wrong: ${JSON.stringify(resting.map(block => block.borderBottomWidth))}`)
  await page.screenshot({ path: `${artifactDir}/shrubbery-empty-blocks-rest.png`, fullPage: false })

  const pointerTarget = page.locator(`sh-editor-host .ProseMirror > p[data-block-id="${resting[1].id}"]`)
  await pointerTarget.click()
  await page.waitForFunction(id => document.querySelector('sh-editor-host')?.shadowRoot
    ?.querySelector(`.ProseMirror > p[data-block-id="${id}"]`)?.hasAttribute('data-block-focused'), resting[1].id)
  const pointerFocused = (await emptyBlocks(page)).find(block => block.id === resting[1].id)
  assert(pointerFocused && pointerFocused.lineHeight !== '10px' && pointerFocused.paddingTop === '6px'
    && pointerFocused.markerLeft === '8px' && pointerFocused.markerWidth === '5px' && pointerFocused.markerHeight === '5px',
  `pointer focus did not restore the editing line: ${JSON.stringify(pointerFocused)}`)

  await page.locator('sh-editor-host .ProseMirror > p').filter({ hasText: 'After two rests.' }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowUp')
  await page.waitForFunction(id => document.querySelector('sh-editor-host')?.shadowRoot
    ?.querySelector(`.ProseMirror > p[data-block-id="${id}"]`)?.hasAttribute('data-block-focused'), resting[2].id)
  const afterKeyboard = await emptyBlocks(page)
  const keyboardFocused = afterKeyboard.find(block => block.id === resting[2].id)
  const previousAtRest = afterKeyboard.find(block => block.id === resting[1].id)
  assert(keyboardFocused && keyboardFocused.lineHeight !== '10px' && keyboardFocused.markerWidth === '5px',
    `keyboard focus did not restore the next blank: ${JSON.stringify(keyboardFocused)}`)
  assert(previousAtRest?.lineHeight === '10px' && previousAtRest.markerHeight === '2px',
    `hover alone changed the previous blank's layout: ${JSON.stringify(previousAtRest)}`)
  await page.screenshot({ path: `${artifactDir}/shrubbery-empty-blocks-focused.png`, fullPage: false })

  await page.goto(`http://127.0.0.1:${port}/settings-browser-harness.html`, { waitUntil: 'domcontentloaded' })
  await waitForSettings(page)
  await settings.getByRole('button', { name: 'Appearance', exact: true }).click()
  await materialSelect.selectOption('continuous')
  await page.waitForFunction(() => document.documentElement.dataset.editorMaterial === 'continuous')

  await page.goto(`http://127.0.0.1:${port}/browser-harness.html`, { waitUntil: 'commit' })
  await waitForWorkspace(page)
  await openArchitecture(page)
  await applyWorkspaceSkin(page, 'risograph', 'light')
  const continuous = await editorSurface(page)
  assert(continuous.rootMaterial === 'continuous' && continuous.hostMaterial === 'continuous', 'Continuous left a material attribute behind')
  assert(continuous.mountBackground === continuous.editorBackground, 'Continuous did not flatten the editor onto its pane')
  assert(continuous.borderTopWidth === '0px' && continuous.boxShadow === 'none', 'Continuous acquired physical-page framing')
  await page.screenshot({ path: `${artifactDir}/shrubbery-art-continuous-light.png`, fullPage: false })

  await page.goto(`http://127.0.0.1:${port}/settings-browser-harness.html`, { waitUntil: 'domcontentloaded' })
  await waitForSettings(page)
  await settings.getByRole('button', { name: 'Appearance', exact: true }).click()
  assert(await materialSelect.inputValue() === 'continuous', 'Continuous was not restored')
  await materialSelect.selectOption('discrete')
  await page.waitForFunction(() => document.documentElement.dataset.editorMaterial === 'discrete')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await waitForSettings(page)
  await settings.getByRole('button', { name: 'Appearance', exact: true }).click()
  assert(await materialSelect.inputValue() === 'discrete', 'Discrete was not restored after reload')

  assert(pageErrors.length === 0, `page errors: ${pageErrors.join('\n')}`)
  assert(consoleErrors.length === 0, `console errors: ${consoleErrors.join('\n')}`)
  process.stdout.write(`${JSON.stringify({
    ok: true,
    browser: 'chromium',
    discreteDistinctSurface: true,
    continuousFlatSurface: true,
    darkDiscrete: true,
    settingsPersistence: true,
    editorBehaviorLive: true,
    emptyBlockRestAndFocus: true,
    screenshots: [
      `${artifactDir}/shrubbery-art-discrete-light.png`,
      `${artifactDir}/shrubbery-art-discrete-dark.png`,
      `${artifactDir}/shrubbery-art-continuous-light.png`,
      `${artifactDir}/shrubbery-empty-blocks-rest.png`,
      `${artifactDir}/shrubbery-empty-blocks-focused.png`,
    ],
  }, null, 2)}\n`)
} finally {
  await page.close().catch(() => undefined)
  await context.close().catch(() => undefined)
  await browser.close().catch(() => undefined)
  await server.close()
}
