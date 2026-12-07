import { mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Page } from 'playwright'
import { createServer } from 'vite'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const artifactDir = process.env.SHRUBBERY_THEMES_ARTIFACT_DIR ?? '/private/tmp/shrubbery-themes-matrix'
const requestedPort = Number(process.env.SHRUBBERY_THEMES_BROWSER_PORT ?? 0)
const headed = process.env.SHRUBBERY_THEMES_HEADED === '1'
const skins = ['vesper', 'prophecy', 'electricity', 'risograph'] as const
const themes = ['light', 'dark'] as const

type Skin = (typeof skins)[number]
type Theme = (typeof themes)[number]

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`themes-browser-harness assertion failed: ${message}`)
}

function luminance(value: string): number {
  const hex = value.match(/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i)
  const rgb = value.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i)
  const values = hex ? hex.slice(1, 4).map(channel => Number.parseInt(channel, 16)) : rgb?.slice(1, 4).map(Number)
  if (!values) throw new Error(`Cannot parse browser color ${JSON.stringify(value)}`)
  const channels = values.map(channel => {
    const normalized = channel / 255
    return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
}

function contrast(foreground: string, background: string): number {
  const first = luminance(foreground)
  const second = luminance(background)
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
}

async function applyAppearance(
  page: Page,
  skin: Skin,
  theme: Theme,
  material: 'default' | 'continuous' = 'default',
): Promise<void> {
  await page.evaluate(({ skin: nextSkin, theme: nextTheme, material: nextMaterial }) => {
    const resolvedMaterial = nextMaterial === 'default' && (nextSkin === 'risograph') ? 'discrete' : 'continuous'
    for (const target of [document.documentElement, document.body]) {
      target.dataset.skin = nextSkin
      target.dataset.theme = nextTheme
    }
    if (resolvedMaterial === 'discrete') document.documentElement.dataset.editorMaterial = 'discrete'
    else document.documentElement.dataset.editorMaterial = 'continuous'
    const harness = document.querySelector<HTMLElement>('#harness-root')
    if (harness) {
      harness.dataset.skin = nextSkin
      harness.dataset.theme = nextTheme
    }
    for (const bar of document.querySelectorAll<HTMLElement & { activeSkin?: string }>('mn-top-bar, mn-app-bar')) {
      bar.activeSkin = nextSkin
    }
  }, { skin, theme, material })
  await page.evaluate(() => new Promise<void>(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  }))
  await page.waitForTimeout(360)
}

interface AppearanceSnapshot {
  readonly colors: Record<string, string>
  readonly fontFamily: string
  readonly editorFontFamily: string
  readonly domitianLoaded: boolean
  readonly windowBackdropFilter: string
  readonly floatingBackdropFilter: string
  readonly runtimeScrollbarColor: string
  readonly runtimeScrollbarWidth: string
  readonly topBarBackground: string
  readonly controlRadius: string
  readonly surfaceRadius: string
  readonly editorMaterial: string
  readonly overflow: boolean
  readonly settingsPanelRadius: string
  readonly settingsPanelShadow: string
  readonly settingsFrameOverflow: boolean
  readonly settingsScrollbarColor: string
  readonly settingsScrollbarWidth: string
  readonly tabStripScrollbarWidth: string
}

async function snapshot(page: Page, surface: 'workspace' | 'settings'): Promise<AppearanceSnapshot> {
  return page.evaluate(async (surfaceKind) => {
    const requests = [
      ['canvas', '--mn-color-surface-canvas', 'backgroundColor'],
      ['base', '--mn-color-surface-base', 'backgroundColor'],
      ['editor', '--mn-color-surface-editor', 'backgroundColor'],
      ['panel', '--mn-color-surface-panel', 'backgroundColor'],
      ['sunken', '--mn-color-surface-sunken', 'backgroundColor'],
      ['editorCanvas', '--mn-editor-canvas-surface', 'backgroundColor'],
      ['editorSheet', '--mn-editor-sheet-surface', 'backgroundColor'],
      ['primary', '--mn-color-text-primary', 'color'],
      ['secondary', '--mn-color-text-secondary', 'color'],
      ['tertiary', '--mn-color-text-tertiary', 'color'],
      ['title', '--mn-color-text-title', 'color'],
      ['accentText', '--mn-color-text-accent', 'color'],
      ['accentStrong', '--mn-color-text-accent-strong', 'color'],
      ['link', '--mn-color-text-link', 'color'],
      ['accent', '--mn-color-accent', 'backgroundColor'],
      ['onAccent', '--mn-color-text-on-accent', 'color'],
      ['topBar', '--mn-top-bar-bg', 'backgroundColor'],
      ['topBarText', '--mn-top-bar-text', 'color'],
      ['topBarMuted', '--mn-top-bar-text-muted', 'color'],
      ['warningText', '--mn-color-warning-text', 'color'],
      ['warningSurface', '--mn-color-warning-surface', 'backgroundColor'],
      ['infoText', '--mn-color-info', 'color'],
      ['infoSurface', '--mn-color-info-surface', 'backgroundColor'],
      ['borderStrong', '--mn-color-border-strong', 'backgroundColor'],
      ['wireCard', '--mn-color-surface-wire-card', 'backgroundColor'],
      ['wirePin', '--mn-color-surface-wire-pin', 'backgroundColor'],
      ['wire50', '--mn-color-wire-50', 'backgroundColor'],
      ['wire400', '--mn-color-wire-400', 'backgroundColor'],
      ['wire600', '--mn-color-wire-600', 'backgroundColor'],
    ] as const
    const colors: Record<string, string> = {}
    for (const [name, variable, property] of requests) {
      const probe = document.createElement('span')
      probe.style.position = 'fixed'
      probe.style.opacity = '0'
      probe.style.pointerEvents = 'none'
      if (property === 'color') probe.style.color = `var(${variable})`
      else probe.style.backgroundColor = `var(${variable})`
      document.body.appendChild(probe)
      colors[name] = getComputedStyle(probe)[property]
      probe.remove()
    }
    const root = getComputedStyle(document.documentElement)
    const editor = surfaceKind === 'workspace'
      ? document.querySelector('sh-editor-host')?.shadowRoot?.querySelector<HTMLElement>('.ProseMirror')
      : undefined
    if (surfaceKind === 'workspace' && !editor) throw new Error('real document editor is unavailable')
    const settingsRoot = surfaceKind === 'settings' ? document.querySelector('mn-settings-page')?.shadowRoot : undefined
    const settingsPanel = settingsRoot?.querySelector<HTMLElement>('.panel')
    const settingsFrame = settingsRoot?.querySelector<HTMLElement>('.root')
    const settingsMain = settingsRoot?.querySelector<HTMLElement>('.main')
    const tabStrip = surfaceKind === 'workspace' ? document.querySelector<HTMLElement>('[data-layout-node-kind="tabs"]') : undefined
    if (surfaceKind === 'settings' && (!settingsPanel || !settingsFrame || !settingsMain)) throw new Error('real Settings frame is unavailable')
    const floating = document.createElement('mn-context-menu') as HTMLElement & { updateComplete?: Promise<unknown> }
    floating.style.visibility = 'hidden'
    floating.setAttribute('open', '')
    document.body.appendChild(floating)
    await floating.updateComplete
    const floatingMenu = floating.shadowRoot?.querySelector<HTMLElement>('.menu')
    if (!floatingMenu) throw new Error('real floating menu is unavailable')
    const floatingBackdropFilter = getComputedStyle(floatingMenu).backdropFilter
    floating.remove()
    const table = document.createElement('sh-sparql-table-view') as HTMLElement & { updateComplete?: Promise<unknown> }
    table.style.visibility = 'hidden'
    document.body.appendChild(table)
    await table.updateComplete
    const tableStage = table.shadowRoot?.querySelector<HTMLElement>('.stage')
    if (!tableStage) throw new Error('real runtime SPARQL scroller is unavailable')
    const runtimeScrollbarColor = getComputedStyle(tableStage, '::-webkit-scrollbar-thumb').backgroundColor
    const runtimeScrollbarWidth = getComputedStyle(tableStage, '::-webkit-scrollbar').width
    table.remove()
    return {
      colors,
      fontFamily: root.fontFamily,
      editorFontFamily: editor ? getComputedStyle(editor).fontFamily : '',
      domitianLoaded: document.fonts.check('16px Domitian'),
      windowBackdropFilter: root.getPropertyValue('--mn-window-backdrop-filter').trim(),
      floatingBackdropFilter,
      runtimeScrollbarColor,
      runtimeScrollbarWidth,
      topBarBackground: root.getPropertyValue('--mn-top-bar-bg').trim(),
      controlRadius: root.getPropertyValue('--mn-radius-control').trim(),
      surfaceRadius: root.getPropertyValue('--mn-radius-surface').trim(),
      editorMaterial: document.documentElement.dataset.editorMaterial ?? 'continuous',
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      settingsPanelRadius: settingsPanel ? getComputedStyle(settingsPanel).borderRadius : '',
      settingsPanelShadow: settingsPanel ? getComputedStyle(settingsPanel).boxShadow : '',
      settingsFrameOverflow: settingsFrame ? settingsFrame.scrollWidth > settingsFrame.clientWidth : false,
      settingsScrollbarColor: settingsMain ? getComputedStyle(settingsMain, '::-webkit-scrollbar-thumb').backgroundColor : '',
      settingsScrollbarWidth: settingsMain ? getComputedStyle(settingsMain, '::-webkit-scrollbar').width : '',
      tabStripScrollbarWidth: tabStrip ? getComputedStyle(tabStrip).scrollbarWidth : '',
    }
  }, surface)
}

function alpha(value: string): number {
  if (value.startsWith('rgb(')) return 1
  const match = value.match(/rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\s*\)/i)
  if (!match) throw new Error(`Cannot parse browser alpha ${JSON.stringify(value)}`)
  return Number(match[1])
}

function audit(
  snapshot: AppearanceSnapshot,
  skin: Skin,
  theme: Theme,
  surface: 'workspace' | 'settings',
  expectedMaterial: 'continuous' | 'discrete',
): number {
  const label = `${surface}/${skin}/${theme}/${expectedMaterial}`
  const colors = snapshot.colors
  assert(snapshot.editorMaterial === expectedMaterial,
    `${label} resolved to ${snapshot.editorMaterial} instead`)
  if (expectedMaterial === 'continuous') {
    const continuousSurface = skin === 'prophecy' && theme === 'dark' ? colors.editor : colors.base
    assert(colors.editorCanvas === colors.editorSheet && colors.editorSheet === continuousSurface,
      `${label} did not flatten the editor onto the intended continuous surface: ${JSON.stringify({ canvas: colors.editorCanvas, sheet: colors.editorSheet, expected: continuousSurface })}`)
  } else {
    assert(colors.editorSheet === colors.editor && colors.editorSheet !== colors.editorCanvas,
      `${label} did not keep a distinct editor surface inside the pane`)
  }
  assert(new Set([colors.canvas, colors.base, colors.editor, colors.panel]).size >= 3,
    `${label} collapsed its distinct room, work, and editor surfaces`)
  assert(!snapshot.overflow, `${label} has horizontal document overflow`)
  assert(snapshot.controlRadius === (skin === 'prophecy' ? '0px' : skin === 'electricity' ? '8px' : '2px'), `${label} lost its control geometry`)
  assert(snapshot.surfaceRadius === (skin === 'risograph' ? '4px' : skin === 'vesper' ? '5px' : skin === 'electricity' ? '14px' : '2px'),
    `${label} lost its surface geometry`)
  if (skin === 'risograph') {
    assert(snapshot.fontFamily.includes('Public Sans'), `${label} did not take Public Sans chrome`)
    if (surface === 'workspace') assert(snapshot.editorFontFamily.includes('Piazzolla'), `${label} did not retain Piazzolla prose`)
  } else if (skin === 'vesper') {
    assert(snapshot.fontFamily.includes('Literata'), `${label} did not take Literata chrome`)
    if (surface === 'workspace') assert(snapshot.editorFontFamily.includes('Literata'), `${label} did not take Literata prose`)
    if (theme === 'light') {
      assert(colors.wire600 === colors.accentText, `${label} wire text lost its antique-gold accent`)
      assert(contrast(colors.wire400, colors.wireCard) >= 3, `${label} pin border/card contrast is below 3:1`)
      assert(contrast(colors.wire400, colors.wirePin) >= 3, `${label} pin border/pin contrast is below 3:1`)
    } else assert(colors.wire400 === colors.accent, `${label} wire borders lost their candlelit-gold accent`)
  } else if (skin === 'electricity') {
    assert(snapshot.fontFamily.includes('Inter'), `${label} did not take Inter chrome`)
    assert(snapshot.windowBackdropFilter.includes('blur'), `${label} lost its refracted-glass material role`)
    assert(snapshot.floatingBackdropFilter.includes('blur'), `${label} floating materials did not consume the glass filter`)
    if (theme === 'light') {
      assert(alpha(colors.wireCard) >= 0.94, `${label} wire cards are too transparent: ${colors.wireCard}`)
      assert(alpha(colors.wirePin) >= 0.94, `${label} pins are too transparent: ${colors.wirePin}`)
    }
    if (surface === 'workspace') assert(snapshot.editorFontFamily.includes('Piazzolla'), `${label} did not retain Piazzolla prose`)
  } else {
    assert(snapshot.fontFamily.includes('Domitian'), `${label} did not take Domitian chrome`)
    assert(snapshot.domitianLoaded, `${label} did not finish loading the Domitian face`)
    if (surface === 'workspace') assert(snapshot.editorFontFamily.includes('Domitian'), `${label} did not take Domitian prose`)
  }
  assert(snapshot.runtimeScrollbarWidth === '8px', `${label} runtime SPARQL results kept their system scrollbar width`)
  assert(snapshot.runtimeScrollbarColor.includes(colors.borderStrong), `${label} runtime SPARQL results did not consume the themed scrollbar color`)
  if (surface === 'settings') {
    assert(snapshot.settingsPanelRadius === snapshot.surfaceRadius, `${label} panel did not consume the skin radius`)
    assert(snapshot.settingsPanelShadow !== 'none', `${label} panel lost its material depth`)
    assert(!snapshot.settingsFrameOverflow, `${label} Settings frame has horizontal overflow`)
    assert(snapshot.settingsScrollbarWidth === '8px', `${label} Settings kept its system scrollbar width`)
    assert(snapshot.settingsScrollbarColor.includes(colors.borderStrong), `${label} Settings did not consume the themed scrollbar color`)
  } else if (snapshot.tabStripScrollbarWidth) {
    assert(snapshot.tabStripScrollbarWidth === 'none', `${label} revived an intentionally hidden tab-strip scrollbar`)
  }

  const ratios: Array<readonly [string, number]> = [
    ['primary/base', contrast(colors.primary, colors.base)],
    ['secondary/base', contrast(colors.secondary, colors.base)],
    ['secondary/canvas', contrast(colors.secondary, colors.canvas)],
    ['tertiary/base', contrast(colors.tertiary, colors.base)],
    ['tertiary/canvas', contrast(colors.tertiary, colors.canvas)],
    ['tertiary/sunken', contrast(colors.tertiary, colors.sunken)],
    ['title/base', contrast(colors.title, colors.base)],
    ['accent/base', contrast(colors.accentText, colors.base)],
    ['accent-strong/base', contrast(colors.accentStrong, colors.base)],
    ['link/base', contrast(colors.link, colors.base)],
    ['on-accent/accent', contrast(colors.onAccent, colors.accent)],
    ['warning/text-surface', contrast(colors.warningText, colors.warningSurface)],
    ['info/text-surface', contrast(colors.infoText, colors.infoSurface)],
    ['wire/text-surface', contrast(colors.wire600, colors.wire50)],
  ]
  if (snapshot.topBarBackground.includes('gradient')) {
    const stops = snapshot.topBarBackground.match(/#[\da-f]{6}\b/gi) ?? []
    assert(stops.length > 0, `${label} did not expose its top-bar gradient stops`)
    stops.forEach((stop, index) => {
      ratios.push([`top-bar/text-stop-${index}`, contrast(colors.topBarText, stop)])
      ratios.push([`top-bar/muted-stop-${index}`, contrast(colors.topBarMuted, stop)])
    })
  } else {
    ratios.push(['top-bar/text', contrast(colors.topBarText, colors.topBar)])
    ratios.push(['top-bar/muted', contrast(colors.topBarMuted, colors.topBar)])
  }
  for (const [role, ratio] of ratios) assert(ratio >= 4.5, `${label} ${role} contrast is ${ratio.toFixed(2)}:1`)
  return Math.min(...ratios.map(([, ratio]) => ratio))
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
if (!port) throw new Error('Themes browser harness could not resolve its Vite port')
const browser = await chromium.launch({ headless: !headed, slowMo: headed ? 40 : 0 })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
const pageErrors: string[] = []
const consoleErrors: string[] = []
page.on('pageerror', error => pageErrors.push(error.stack ?? error.message))
page.on('console', message => {
  if (message.type() === 'error') consoleErrors.push(message.text())
})

try {
  await mkdir(artifactDir, { recursive: true })
  await page.goto(`http://127.0.0.1:${port}/browser-harness.html`, { waitUntil: 'commit' })
  await page.waitForFunction(() => window.__organism?.state.ready === true || Boolean(window.__organism?.state.error))
  assert(await page.evaluate(() => window.__organism?.state.error == null), 'workspace boot failed')
  await page.locator('.app-container mn-home-view [data-document-id="architecture"] button.doc-open').click()
  await page.waitForFunction(() => window.__organism?.state.activeDocumentId === 'architecture')
  await page.locator('sh-editor-host').waitFor({ state: 'visible' })

  let minimumContrast = Number.POSITIVE_INFINITY
  for (const skin of skins) {
    for (const theme of themes) {
      for (const material of ['default', 'continuous'] as const) {
        await applyAppearance(page, skin, theme, material)
        const expectedMaterial = material === 'default' && (skin === 'risograph') ? 'discrete' : 'continuous'
        minimumContrast = Math.min(minimumContrast, audit(
          await snapshot(page, 'workspace'), skin, theme, 'workspace', expectedMaterial,
        ))
        await page.screenshot({
          path: `${artifactDir}/workspace-${skin}-${theme}-${material}.png`,
          fullPage: false,
        })
      }
    }
  }

  await page.goto(`http://127.0.0.1:${port}/settings-browser-harness.html`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => window.__settingsHarness?.state.ready === true || Boolean(window.__settingsHarness?.state.error))
  assert(await page.evaluate(() => window.__settingsHarness?.state.error == null), 'Settings boot failed')
  const settings = page.locator('mn-settings-page')
  await settings.getByRole('button', { name: 'Appearance', exact: true }).click()
  const skinSelect = settings.getByLabel('Skin', { exact: true })
  const themeSelect = settings.getByLabel('Theme', { exact: true })
  const materialSelect = settings.getByLabel('Editor layout', { exact: true })
  assert(await materialSelect.inputValue() === 'default', 'Editor layout did not begin on Default')
  for (const skin of skins) {
    for (const theme of themes) {
      await skinSelect.selectOption(skin)
      await themeSelect.selectOption(theme)
      await page.waitForFunction(({ skin: expectedSkin, theme: expectedTheme }) =>
        document.documentElement.dataset.skin === expectedSkin
        && document.documentElement.dataset.theme === expectedTheme,
      { skin, theme })
      await page.waitForTimeout(360)
      const persisted = await page.evaluate(() => {
        const raw = localStorage.getItem('shrubbery.organism.settings.v1')
        return raw ? JSON.parse(raw) as { skin?: string; theme?: string; editorMaterial?: string } : {}
      })
      assert(persisted.skin === skin && persisted.theme === theme && persisted.editorMaterial === 'default',
        `${skin}/${theme} Settings selection was not persisted`)
      minimumContrast = Math.min(minimumContrast, audit(
        await snapshot(page, 'settings'), skin, theme, 'settings', skin === 'risograph' ? 'discrete' : 'continuous',
      ))
      await page.screenshot({ path: `${artifactDir}/settings-${skin}-${theme}.png`, fullPage: false })
    }
  }

  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => window.__settingsHarness?.state.ready === true || Boolean(window.__settingsHarness?.state.error))
  assert(await page.evaluate(() => window.__settingsHarness?.state.error == null), 'Settings reload failed')
  await settings.getByRole('button', { name: 'Appearance', exact: true }).click()
  assert(await skinSelect.inputValue() === 'risograph' && await themeSelect.inputValue() === 'dark'
    && await materialSelect.inputValue() === 'default',
  'Settings did not restore the persisted skin, theme and editor layout')
  assert(await page.evaluate(() => document.documentElement.dataset.skin === 'risograph'
    && document.documentElement.dataset.theme === 'dark'
    && document.documentElement.dataset.editorMaterial === 'discrete'), 'reloaded Settings applied the wrong appearance')

  await materialSelect.selectOption('continuous')
  assert(await page.evaluate(() => document.documentElement.dataset.editorMaterial === 'continuous'),
    'Continuous canvas override did not resolve')
  await skinSelect.selectOption('risograph')
  assert(await page.evaluate(() => document.documentElement.dataset.skin === 'risograph'
    && document.documentElement.dataset.editorMaterial === 'continuous'),
  'skin change discarded the explicit Continuous canvas override')
  await materialSelect.selectOption('default')
  assert(await page.evaluate(() => document.documentElement.dataset.editorMaterial === 'discrete'),
    'returning to Default did not restore Risograph’s discrete page')

  assert(pageErrors.length === 0, `page errors: ${pageErrors.join('\n')}`)
  assert(consoleErrors.length === 0, `console errors: ${consoleErrors.join('\n')}`)
  process.stdout.write(`${JSON.stringify({
    ok: true,
    browser: 'chromium',
    workspaceAppearances: skins.length * themes.length * 2,
    workspaceLayouts: ['default', 'continuous'],
    settingsAppearances: skins.length * themes.length,
    settingsComputedStyleAudits: skins.length * themes.length,
    persistenceReload: true,
    minimumContrast: Number(minimumContrast.toFixed(2)),
    artifactDir,
  }, null, 2)}\n`)
} finally {
  await page.close().catch(() => undefined)
  await browser.close().catch(() => undefined)
  await server.close()
}
