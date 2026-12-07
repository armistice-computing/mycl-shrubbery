import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const packageRoot = resolve(here, '..')
const source = readFileSync(resolve(packageRoot, 'src/icons.ts'), 'utf8')
const names = [...source.matchAll(/^ {2}'([^']+)':/gm)].map(match => match[1])
if (!names.includes('loader')) names.push('loader')

const aliases = {
  add: 'plus',
  blockquote: 'quote',
  branch: 'git-branch',
  'bullet-list': 'list',
  clear: 'x',
  close: 'x',
  comment: 'message-square',
  computer: 'monitor',
  copy: 'clipboard',
  database: 'database',
  'database-search': 'search',
  document: 'file-text',
  error: 'circle-alert',
  'file-plus-corner': 'file-plus',
  footnote: 'type',
  fullscreen: 'maximize-2',
  garden: 'leaf',
  graph: 'share',
  'graph-star': 'share',
  hash: 'type',
  help: 'circle-help',
  'help-circle': 'circle-help',
  highlight: 'pencil',
  highlighter: 'pencil',
  'heading-1': 'type',
  'heading-2': 'type',
  'heading-3': 'type',
  heading1: 'type',
  heading2: 'type',
  heading3: 'type',
  hexagon: 'square',
  diamond: 'square',
  'image-plus': 'image',
  'insert-image': 'image',
  link: 'external-link',
  'list-ordered': 'list',
  loader: 'loader',
  'loader-circle': 'loader',
  'maximize-2': 'maximize',
  merge: 'git-merge',
  'minimize-2': 'minimize',
  more: 'menu',
  'more-horizontal': 'menu',
  network: 'share',
  'ordered-list': 'list',
  'panel-left': 'panels-top-left',
  'panel-right': 'panels-top-left',
  'plain-text': 'type',
  refresh: 'refresh-cw',
  'redo-2': 'rotate-cw',
  'share-2': 'share',
  'sliders-horizontal': 'sliders',
  sprout: 'leaf',
  strike: 'type',
  strikethrough: 'type',
  'table-column-left': 'table',
  'table-column-right': 'table',
  'table-row-above': 'table',
  'table-row-below': 'table',
  tag: 'bookmark',
  'task-list': 'list-checks',
  'text-search': 'file-search',
  'trash-2': 'trash',
  'undo-2': 'rotate-ccw',
  undo: 'rotate-ccw',
  'volume-2': 'volume-2',
  warning: 'circle-alert',
  'wifi-off': 'circle-x',
  wire: 'share',
  'alert-circle': 'circle-alert',
  'alert-triangle': 'circle-alert',
  'calendar-days': 'calendar',
  fullscreen: 'maximize',
  house: 'home',
  'search-x': 'x',
  stop: 'square',
  superscript: 'type',
}

const solarAliases = {
  ...aliases,
  'alert-circle': 'info-circle',
  'alert-triangle': 'danger-square',
  'align-center': 'align-horizontal-center',
  'arrow-down': 'arrow-down',
  'arrow-left': 'arrow-left',
  'arrow-right': 'arrow-right',
  'arrow-up': 'arrow-up',
  'book-open': 'book',
  bold: 'text-bold',
  'chevron-down': 'alt-arrow-down',
  'chevron-left': 'alt-arrow-left',
  'chevron-right': 'alt-arrow-right',
  'chevron-up': 'alt-arrow-up',
  'circle-check': 'check',
  'circle-slash': 'close-circle',
  clear: 'close',
  close: 'close',
  'corner-up-right': 'arrow-right-up',
  'database-search': 'database-search',
  diamond: 'diamond',
  error: 'danger-square',
  'external-link': 'link-square',
  file: 'document',
  'file-text': 'document',
  document: 'document',
  'calendar-days': 'calendar-mark',
  bot: 'bot',
  block: 'stop',
  'cpu-bolt': 'cpu-bolt',
  'folder-open': 'folder-open',
  graph: 'share-circle',
  'graph-star': 'share-circle',
  network: 'share-circle',
  highlighter: 'highlighter',
  highlight: 'highlighter',
  wire: 'plug-circle',
  flame: 'fire',
  hash: 'hashtag',
  'help-circle': 'question-square',
  help: 'question-square',
  'image-plus': 'gallery-add',
  'insert-image': 'gallery-add',
  info: 'info-circle',
  italic: 'text-italic',
  link: 'link',
  'list-checks': 'checklist',
  loader: 'refresh-circle',
  'loader-circle': 'refresh-circle',
  'maximize-2': 'maximize-square',
  'message-circle': 'chat-round',
  'message-square': 'chat-square',
  'minimize-2': 'minimize-square',
  more: 'menu-dots',
  'more-horizontal': 'menu-dots',
  'panel-left': 'sidebar',
  'panel-right': 'sidebar',
  pencil: 'pen',
  'plain-text': 'text',
  plus: 'add',
  quote: 'quote-square',
  'redo-2': 'undo-right-square',
  refresh: 'refresh',
  'rotate-ccw': 'refresh',
  search: 'magnifier',
  'search-x': 'magnifier-x',
  'sliders-horizontal': 'slider-minimalistic-horizontal',
  sliders: 'slider-minimalistic-horizontal',
  square: 'stop',
  stop: 'stop',
  strikethrough: 'text-cross',
  strike: 'text-cross',
  tag: 'hashtag',
  'task-list': 'checklist',
  'trash-2': 'trash-bin-minimalistic-2',
  trash: 'trash-bin-minimalistic',
  type: 'text',
  underline: 'text-underline',
  undo: 'refresh',
  'undo-2': 'undo-left-square',
  unlock: 'lock-keyhole-minimalistic-unlocked',
  'volume-2': 'volume-loud',
  warning: 'danger-square',
  'wifi-off': 'close',
  x: 'close',
  'zoom-in': 'magnifier-zoom-in',
  'zoom-out': 'magnifier-zoom-out',
  add: 'add',
  clock: 'clock-circle',
  comment: 'chat-square',
  footnote: 'text',
  fullscreen: 'maximize-square',
  gauge: 'speedometer-middle',
  'heading-1': 'text-heading',
  'heading-2': 'text-heading',
  'heading-3': 'text-heading',
  heading1: 'text-heading',
  heading2: 'text-heading',
  heading3: 'text-heading',
  hexagon: 'diamond',
  menu: 'hamburger-menu',
  package: 'box-minimalistic',
  'refresh-cw': 'refresh',
  save: 'download',
  'skip-back': 'chevron-first',
  'skip-forward': 'chevron-last',
  superscript: 'text',
  terminal: 'file-terminal',
  zap: 'bolt',
}

for (const [name, expected] of Object.entries({
  bot: 'bot',
  'calendar-days': 'calendar-mark',
  'cpu-bolt': 'cpu-bolt',
  'file-text': 'document',
  graph: 'share-circle',
  highlighter: 'highlighter',
  wire: 'plug-circle',
})) {
  if (solarAliases[name] !== expected) throw new Error(`Solar alias drift: ${name} should be ${expected}`)
}

function lookup(data, name) {
  const entry = data.icons[name] ?? data.aliases?.[name]
  if (!entry?.body && entry?.parent) return lookup(data, entry.parent)
  return entry
}

function mappedName(data, name, style) {
  const preferred = style === 'broken' ? solarAliases[name] ?? name : aliases[name] ?? name
  const candidates = style === 'broken' ? [`${preferred}-broken`, preferred] : [preferred]
  return candidates.find(candidate => lookup(data, candidate)) ?? null
}

function scaleBrokenBody(body) {
  return body.replace(/stroke-width="([\d.]+)"/g, (_match, width) => `stroke-width="${Number((Number(width) * 0.85).toFixed(2))}"`)
}

function generate(set, style) {
  const data = JSON.parse(readFileSync(resolve(packageRoot, `node_modules/@iconify-json/${set}/icons.json`), 'utf8'))
  const missing = []
  const entries = []
  for (const name of names) {
    const mapped = mappedName(data, name, style)
    if (!mapped) {
      missing.push(name)
      continue
    }
    const icon = lookup(data, mapped)
    const body = style === 'broken' ? scaleBrokenBody(icon.body) : icon.body
    entries.push([name, { body }])
  }
  if (missing.length > 0) throw new Error(`No ${set}/${style} icons for: ${missing.join(', ')}`)
  return { data, entries }
}

const solar = generate('solar', 'broken')
const output = `export interface IconPackGlyph {
  readonly body: string
}

export const solarBrokenIcons: Readonly<Record<string, IconPackGlyph>> = ${JSON.stringify(Object.fromEntries(solar.entries), null, 2)}
`
writeFileSync(resolve(packageRoot, 'src/icon-pack-data.ts'), output)

const runtimeNames = [
  'flag', 'flag-off', 'star-shine', 'sun-2', 'sunrise', 'moon-fog', 'revote', 'circle-slash',
  'columns-2', 'pin', 'add', 'block', 'close', 'layers', 'link', 'moon', 'refresh', 'trash', 'wire',
  'arrow-left', 'arrow-right', 'alt-arrow-left', 'alt-arrow-right', 'alt-arrow-up', 'alt-arrow-down',
  'double-alt-arrow-left', 'double-alt-arrow-right',
]
const runtimeEntries = runtimeNames.map(name => {
  const mapped = mappedName(solar.data, name, 'broken')
  if (!mapped) throw new Error(`No Solar runtime icon for ${name}`)
  return [name, { body: scaleBrokenBody(lookup(solar.data, mapped).body) }]
})
const runtimeOutput = `export const solarBrokenRuntimeIcons: Readonly<Record<string, string>> = ${JSON.stringify(Object.fromEntries(runtimeEntries.map(([name, glyph]) => [name, glyph.body])), null, 2)}
`
writeFileSync(resolve(packageRoot, '../runtime/src/icon-pack-data.ts'), runtimeOutput)
console.log(`Generated ${solar.entries.length} Solar Broken mappings and ${runtimeEntries.length} runtime glyphs`)
