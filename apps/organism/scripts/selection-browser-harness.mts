import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { chromium, webkit, type Page } from 'playwright'
import { createServer } from 'vite'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`selection-browser-harness assertion failed: ${message}`)
}

function channels(value: string): number[] {
  return value.match(/[\d.]+/g)?.slice(0, 4).map(Number) ?? []
}

function contrastRatio(inkValue: string, washValue: string, baseValue: string): number {
  const base = channels(baseValue)
  const wash = channels(washValue)
  const alpha = wash[3] ?? 1
  const composited = wash.slice(0, 3).map((channel, index) => channel * alpha + base[index] * (1 - alpha))
  const ink = channels(inkValue).slice(0, 3)
  const luminance = (rgb: number[]): number => {
    const linear = rgb.map(channel => {
      const value = channel / 255
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
  }
  const lighter = Math.max(luminance(composited), luminance(ink))
  const darker = Math.min(luminance(composited), luminance(ink))
  return (lighter + 0.05) / (darker + 0.05)
}

async function selectionProof(page: Page, theme: 'light' | 'dark'): Promise<{ ratio: number; color: string; background: string; ink: string; base: string; nestedRatios: number[] }> {
  const colors = await page.evaluate((requestedTheme) => {
    document.documentElement.dataset.theme = requestedTheme
    const panel = document.createElement('sh-chat-panel')
    const message = document.createElement('div')
    message.className = 'message user'
    const bubble = document.createElement('div')
    bubble.className = 'message-bubble message-content'
    bubble.textContent = 'selected accent text'
    const code = document.createElement('code')
    code.textContent = 'selectedCode'
    const table = document.createElement('table')
    const row = document.createElement('tr')
    const header = document.createElement('th')
    header.textContent = 'Selected header'
    row.appendChild(header)
    table.appendChild(row)
    bubble.append(code, table)
    message.appendChild(bubble)
    panel.appendChild(message)
    document.body.appendChild(panel)
    const range = document.createRange()
    range.selectNodeContents(bubble)
    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)
    const ordinary = getComputedStyle(bubble)
    const highlighted = getComputedStyle(bubble, '::selection')
    const result = {
      ink: highlighted.color,
      wash: highlighted.backgroundColor,
      base: ordinary.backgroundColor,
      nested: [] as Array<{ ink: string; wash: string; base: string }>,
    }
    for (const element of [code, header]) {
      const nestedRange = document.createRange()
      nestedRange.selectNodeContents(element)
      selection.removeAllRanges()
      selection.addRange(nestedRange)
      const nestedOrdinary = getComputedStyle(element)
      const nestedHighlight = getComputedStyle(element, '::selection')
      result.nested.push({
        ink: nestedHighlight.color,
        wash: nestedHighlight.backgroundColor,
        base: nestedOrdinary.backgroundColor,
      })
    }
    panel.remove()
    return result
  }, theme)
  return {
    ratio: contrastRatio(colors.ink, colors.wash, colors.base),
    color: colors.ink,
    background: colors.wash,
    ink: colors.ink,
    base: colors.base,
    nestedRatios: colors.nested.map(nested => contrastRatio(nested.ink, nested.wash, nested.base)),
  }
}

const server = await createServer({
  root: appDir,
  configFile: resolve(appDir, 'vite.config.ts'),
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'warn',
})
await server.listen()
const address = server.httpServer?.address()
const port = typeof address === 'object' && address ? address.port : 0
if (!port) throw new Error('Selection browser harness could not resolve its Vite port')

const proofs: Record<string, unknown> = {}
try {
  for (const [name, engine] of [['chromium', chromium], ['webkit', webkit]] as const) {
    const browser = await engine.launch({ headless: true })
    const page = await browser.newPage({ viewport: { width: 1280, height: 820 } })
    const pageErrors: string[] = []
    page.on('pageerror', error => pageErrors.push(error.stack ?? error.message))
    try {
      await page.goto(`http://127.0.0.1:${port}/file-pane-browser-harness.html`, { waitUntil: 'domcontentloaded' })
      await page.waitForFunction(() => {
        const state = (window as unknown as { __filePaneHarness?: { state: { ready?: boolean; error?: string | null } } }).__filePaneHarness?.state
        return state?.ready === true || Boolean(state?.error)
      })
      const boot = await page.evaluate(() => (window as unknown as { __filePaneHarness?: { state: { error?: string | null } } }).__filePaneHarness?.state)
      assert(boot?.error == null, `${name} fixture boot failed: ${String(boot?.error)}`)
      const input = page.locator('mn-sidebar-panel .search-input')
      assert(await page.locator('mn-sidebar-panel').count() === 1, `${name} sidebar missing: ${(await page.locator('body').innerText()).slice(0, 1000)}`)
      assert(await input.count() === 1, `${name} search missing: ${await page.locator('mn-sidebar-panel').evaluate(element => element.shadowRoot?.innerHTML.slice(0, 2000) ?? '(no shadow root)')}; errors ${pageErrors.join(' | ')}`)
      await input.fill('selected text')
      const sidebar = await input.evaluate(element => {
        const input = element as HTMLInputElement
        input.select()
        return {
          ordinary: getComputedStyle(input).color,
          selected: getComputedStyle(input, '::selection').color,
          background: getComputedStyle(input, '::selection').backgroundColor,
        }
      })
      assert(sidebar.selected === sidebar.ordinary, `${name} changed sidebar ink: ${JSON.stringify(sidebar)}`)
      assert(sidebar.background.includes('79, 134, 107'), `${name} did not paint the accent selection: ${sidebar.background}`)

      await page.evaluate(async url => { await import(url) }, `/@fs${resolve(appDir, '../../packages/chat-kernel/src/chat-panel.ts')}`)
      await page.evaluate(async url => { await import(url) }, `/@fs${resolve(appDir, '../../packages/hoja/src/hoja-editor.ts')}`)
      await page.evaluate(() => {
        const editor = document.createElement('hoja-editor') as HTMLElement & { value: string }
        editor.value = 'composer selection'
        document.body.appendChild(editor)
      })
      const composer = page.locator('hoja-editor .ProseMirror')
      await composer.waitFor()
      const composerSelection = await composer.evaluate(element => {
        const range = document.createRange()
        range.selectNodeContents(element)
        const selection = window.getSelection()!
        selection.removeAllRanges()
        selection.addRange(range)
        return {
          ordinary: getComputedStyle(element).color,
          selected: getComputedStyle(element, '::selection').color,
          background: getComputedStyle(element, '::selection').backgroundColor,
        }
      })
      assert(composerSelection.selected === composerSelection.ordinary, `${name} changed Hoja composer ink: ${JSON.stringify(composerSelection)}`)
      assert(composerSelection.background.includes('79, 134, 107'), `${name} did not paint Hoja composer selection: ${composerSelection.background}`)
      const light = await selectionProof(page, 'light')
      const dark = await selectionProof(page, 'dark')
      assert(light.ratio >= 4.5, `${name} light accent selection contrast was ${JSON.stringify(light)}`)
      assert(dark.ratio >= 4.5, `${name} dark accent selection contrast was ${JSON.stringify(dark)}`)
      for (const [theme, proof] of [['light', light], ['dark', dark]] as const) {
        for (const ratio of proof.nestedRatios) {
          assert(ratio >= 4.5, `${name} ${theme} nested markdown selection contrast was ${ratio}: ${JSON.stringify(proof.nestedRatios)}`)
        }
      }
      assert(pageErrors.length === 0, `${name} page errors: ${pageErrors.join('\n')}`)
      proofs[name] = { sidebar, composerSelection, light, dark, pageErrors }
    } finally {
      await page.close().catch(() => undefined)
      await browser.close().catch(() => undefined)
    }
  }
  process.stdout.write(`${JSON.stringify({ ok: true, ...proofs }, null, 2)}\n`)
} finally {
  await server.close()
}
