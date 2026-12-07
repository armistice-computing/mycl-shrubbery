/**
 * Middle ellipsis for names. A name that does not fit loses its middle
 * instead of its end: "Mobile Mycl + sync — investigation (2026-11-29)" in a
 * narrow pane reads "Mobile Mycl + sy…(2026-11-29)", so dates, numbers and
 * file extensions at the end of a name stay visible (Eschaton, 2026-12-01,
 * after Scott Jenson's Finder story).
 *
 * `midText(name)` renders the name as two spans in a flex row: the head may
 * shrink and shows the "…", the tail never shrinks. When the whole name fits,
 * the spans sit flush and read as one string. The spans are light DOM, so
 * the element's textContent is still the whole name.
 *
 * CSS alone leaves a gap: WebKit draws the "…" after the last whole character
 * that fits, and the head box keeps its width, so up to one character of
 * blank space sits before the tail (and the "…" can follow a space). When a
 * name is cut, a shared ResizeObserver measures it in place and fits the cut
 * itself (see "Fitting" below). It changes only a data
 * attribute, margins and a transform, never the text and never the intrinsic
 * size the layout sees. If measuring is unavailable, the CSS cut stays.
 *
 * A component that uses `midText` adds `midTextStyles` to its static styles.
 * Use it for names (documents, folders, graphs, files, paths). Sentence
 * previews keep the end ellipsis: a sentence cut in the middle reads badly.
 */

import { css, html, type TemplateResult } from 'lit'
import { ref } from 'lit/directives/ref.js'

/** The tail is at least this many characters, when the name has a head left. */
export const MID_TEXT_MIN_TAIL = 5
/** The tail grows to the start of a word, up to this many characters. */
export const MID_TEXT_MAX_TAIL = 12

const WORD_GAP = /\s/
/** A tail may also start just after one of these. */
const AFTER = new Set(['-', '_', '/', '\\', '—', '–', '·', ':', ','])
/** A tail may also start on one of these (keeps ".pdf" or "(2)" whole). */
const ON = new Set(['.', '(', '['])

let segmenter: Intl.Segmenter | null | undefined

function graphemes(text: string): string[] {
  if (segmenter === undefined) {
    const Segmenter = (Intl as { Segmenter?: typeof Intl.Segmenter }).Segmenter
    segmenter = Segmenter ? new Segmenter(undefined, { granularity: 'grapheme' }) : null
  }
  if (segmenter) return Array.from(segmenter.segment(text), (s) => s.segment)
  return Array.from(text)
}

/**
 * Split a name into the part that may be cut and the end that always shows.
 * The tail is the shortest ending of at least MID_TEXT_MIN_TAIL characters
 * that starts a word, up to MID_TEXT_MAX_TAIL. If no word starts in that
 * range, a punctuation break is used, and failing that exactly
 * MID_TEXT_MIN_TAIL characters. A name too short to keep a real head is not
 * split (tail is '').
 */
export function splitMidText(text: string): { head: string; tail: string } {
  text = text.replace(/\s+/g, ' ').trim()
  const chars = graphemes(text)
  const n = chars.length
  if (n < MID_TEXT_MIN_TAIL + 4) return { head: text, tail: '' }
  const longest = Math.min(MID_TEXT_MAX_TAIL, n - 4)
  let start = -1
  for (let len = MID_TEXT_MIN_TAIL; len <= longest && start < 0; len++) {
    const p = n - len
    if (WORD_GAP.test(chars[p - 1]) && !WORD_GAP.test(chars[p])) start = p
  }
  for (let len = MID_TEXT_MIN_TAIL; len <= longest && start < 0; len++) {
    const p = n - len
    if (AFTER.has(chars[p - 1]) || ON.has(chars[p])) start = p
  }
  if (start < 0) start = n - MID_TEXT_MIN_TAIL
  return { head: chars.slice(0, start).join(''), tail: chars.slice(start).join('') }
}

/**
 * The same cut for a fixed character budget, for text drawn without CSS
 * (SVG labels). Returns the name unchanged if it fits.
 */
export function midEllipsize(text: string, max: number): string {
  const chars = graphemes(text)
  if (chars.length <= max) return text
  if (max <= 1) return '…'
  const tail = graphemes(splitMidText(text).tail)
  if (tail.length === 0 || tail.length + 2 > max) {
    return chars.slice(0, Math.max(1, max - 1)).join('').trimEnd() + '…'
  }
  return chars.slice(0, max - tail.length - 1).join('').trimEnd() + '…' + tail.join('')
}

/** A name that, when it does not fit its box, is cut in the middle. */
export function midText(text: string | null | undefined): TemplateResult {
  const { head, tail } = splitMidText(text ?? '')
  if (!tail) return html`<span class="mid-text" dir="auto"><span class="mid-text-head">${head}</span></span>`
  // A fresh callback each render, so lit calls it again when the text of the
  // same element changes and the cut is measured again.
  return html`<span class="mid-text" dir="auto" title=${head + tail} ${ref((el) => queueMidTextFit(el))}><span class="mid-text-head">${head}</span><span class="mid-text-tail">${tail}</span></span>`
}

/** Styles for `midText`. The box that holds it keeps its own width rules. */
export const midTextStyles = css`
  .mid-text {
    display: inline-flex;
    max-width: 100%;
    min-width: 0;
    overflow: hidden;
    vertical-align: bottom;
    white-space: pre;
  }
  .mid-text-head {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .mid-text-tail {
    flex: 0 0 auto;
  }
  /* Fitted (see "Fitting"): the head clips at a measured character boundary
     and the tail draws the "…" just before itself, so the browser's own
     ellipsis placement cannot leave a gap. Every fitted rule paints only
     (clip-path, transform, an absolutely placed "…"): no box changes size,
     so the layout around the name never moves. */
  .mid-text[data-mid-fit] .mid-text-head {
    text-overflow: clip;
  }
  .mid-text[data-mid-fit] .mid-text-tail {
    position: relative;
  }
  .mid-text[data-mid-fit] .mid-text-tail::before {
    content: '…';
    position: absolute;
    top: 0;
    inset-inline-end: 100%;
  }
`

// ---------------------------------------------------------------------------
// Fitting
//
// The CSS layout gives the head a box H wide (the room beside the tail). To
// cut exactly, without changing any box:
//   1. Mark the row data-mid-fit (the head clips; the tail paints a "…"
//      before itself). Marking changes no size.
//   2. Measure the head's prefix widths in place (in clip mode a Range is the
//      real glyph positions) and the "…" (the pseudo-element's used width).
//   3. Choose the longest prefix that fits in H beside the "…" and does not
//      end in whitespace (chooseMidTextCut).
//   4. Hide the head past that prefix with clip-path, and slide the tail back
//      with a transform so its "…" touches the prefix. The blank left over
//      sits after the tail.
// Names that fit are unmarked. Box sizes are the same in every state, so the
// observer does not loop and a container sized to its content never moves.
// ---------------------------------------------------------------------------

/** A prefix this much narrower than its room still counts as fitting (px). */
const FIT_SLACK = 0.25
/** The fitted head stops this far short of its last character's measured end. */
const CLIP_INSET = 0.5

let fittingEnabled = true

/** Turn exact fitting off (the CSS cut remains) or back on. */
export function setMidTextFitting(enabled: boolean): void {
  fittingEnabled = enabled
  if (!enabled) {
    for (const el of observed) clearFit(el as HTMLElement)
  }
}

/**
 * Choose where to cut. `boundaries` are the UTF-16 offsets that end a whole
 * grapheme (ascending, last = text length); `widthAt(i)` is the width of the
 * text up to boundaries[i]; `endsInSpace(i)` says whether that prefix ends in
 * whitespace. Returns the index of the longest prefix whose width plus the
 * ellipsis fits in `room` and that does not end in whitespace, or -1 if none
 * does (then the head shows only the "…").
 */
export function chooseMidTextCut(
  boundaries: readonly number[],
  widthAt: (i: number) => number,
  endsInSpace: (i: number) => boolean,
  room: number,
  ellipsis: number,
): number {
  let lo = 0
  let hi = boundaries.length - 1
  let best = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (widthAt(mid) + ellipsis <= room + FIT_SLACK) {
      best = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  while (best >= 0 && endsInSpace(best)) best--
  return best
}

const observed = new Set<Element>()
const pending = new Set<HTMLElement>()
let observer: ResizeObserver | null | undefined
let frame = 0
/** The last text and room each name was fitted for; unchanged names skip. */
const lastFit = new WeakMap<Element, { text: string; room: number }>()

/** A web font that finishes loading changes every width: measure again. */
function refitAfterFontsLoad(): void {
  const fonts = typeof document !== 'undefined' ? (document as Document & { fonts?: FontFaceSet }).fonts : undefined
  fonts?.addEventListener?.('loadingdone', () => {
    for (const el of observed) {
      lastFit.delete(el)
      pending.add(el as HTMLElement)
    }
    fitPending()
  })
}

function getObserver(): ResizeObserver | null {
  if (observer === undefined) {
    refitAfterFontsLoad()
    observer = typeof ResizeObserver === 'function'
      ? new ResizeObserver((entries) => {
          for (const entry of entries) pending.add(entry.target as HTMLElement)
          fitPending()
        })
      : null
  }
  return observer
}

/** Called by midText's ref on every render of a cut-able name. */
function queueMidTextFit(el: Element | undefined): void {
  if (!fittingEnabled || !el) return
  const ro = getObserver()
  if (!ro) return
  if (!observed.has(el)) {
    observed.add(el)
    ro.observe(el) // the first notification measures it
    return
  }
  pending.add(el as HTMLElement)
  if (!frame && typeof requestAnimationFrame === 'function') {
    frame = requestAnimationFrame(() => {
      frame = 0
      fitPending()
    })
  }
}

function clearFit(el: HTMLElement): void {
  const head = el.querySelector<HTMLElement>(':scope > .mid-text-head')
  const tail = el.querySelector<HTMLElement>(':scope > .mid-text-tail')
  if (head) head.style.removeProperty('clip-path')
  if (tail) tail.style.removeProperty('transform')
  delete el.dataset.midFit
  lastFit.delete(el)
}

type Reading = {
  el: HTMLElement
  head: HTMLElement
  tail: HTMLElement
  text: string
  /** The head's box: the room the CSS layout gives it beside the tail. */
  room: number
  rtl: boolean
  widthTo: (offset: number) => number
  ellipsis: number
}

/**
 * Passes, so the page lays out once: mark every changed row (paint-only, so
 * no box moves), read them all, then write.
 */
function fitPending(): void {
  // Elements removed while hidden never get a size notification; drop them
  // here so the observer does not keep them alive.
  for (const el of observed) {
    if (!el.isConnected) {
      observer?.unobserve(el)
      observed.delete(el)
      pending.delete(el as HTMLElement)
    }
  }
  const changed: HTMLElement[] = []
  for (const el of pending) {
    if (!fittingEnabled || !el.isConnected) continue
    const head = el.querySelector<HTMLElement>(':scope > .mid-text-head')
    const last = lastFit.get(el)
    // Unchanged names (same text, same box) skip: one rect read each.
    if (head && last && head.textContent === last.text && Math.abs(head.getBoundingClientRect().width - last.room) < 0.01) continue
    // A name that is not fitted and does not overflow needs nothing: most
    // rows of a long list. Only cut rows are marked and measured.
    if (head && el.dataset.midFit === undefined && head.scrollWidth <= head.clientWidth) {
      lastFit.set(el, { text: head.textContent ?? '', room: head.getBoundingClientRect().width })
      continue
    }
    changed.push(el)
  }
  pending.clear()
  if (changed.length === 0) return
  const marks = changed.map((el) => ({ el, wasFit: el.dataset.midFit !== undefined }))
  for (const { el } of marks) el.dataset.midFit = ''
  const plans = marks.map(({ el, wasFit }) => {
    const reading = readRow(el)
    return { el, wasFit, reading, cut: reading ? planCut(reading) : null }
  })
  releaseRange()
  for (const { el, wasFit, reading, cut } of plans) {
    if (!reading || cut === null) {
      if (!wasFit) delete el.dataset.midFit
      continue
    }
    const { head, tail, text, room, rtl } = reading
    if (cut === 'fits') {
      delete el.dataset.midFit
      head.style.removeProperty('clip-path')
      tail.style.removeProperty('transform')
    } else {
      // Show the prefix (less CLIP_INSET), then the "…", then the tail.
      const shown = Math.max(0, cut - CLIP_INSET)
      const hide = Math.max(0, room - shown)
      const shift = Math.min(0, shown + reading.ellipsis - room)
      head.style.setProperty('clip-path', rtl ? `inset(0 0 0 ${hide}px)` : `inset(0 ${hide}px 0 0)`)
      tail.style.setProperty('transform', `translateX(${rtl ? -shift : shift}px)`)
    }
    lastFit.set(el, { text, room })
  }
}

/**
 * One Range for all measuring. A browser keeps every live Range up to date
 * on every later DOM change, so a Range per name (thousands in global
 * search) made WebKit hang on the next keystroke, when lit replaced the
 * result rows. The range is collapsed to the document after each pass, so
 * it points at nothing that changes.
 */
let sharedRange: Range | null = null

function measuringRange(): Range {
  sharedRange ??= document.createRange()
  return sharedRange
}

function releaseRange(): void {
  sharedRange?.setStart(document, 0)
  sharedRange?.collapse(true)
}

function textNode(el: HTMLElement): Text | null {
  return Array.from(el.childNodes).find((node): node is Text => node.nodeType === 3 && !!(node as Text).data) ?? null
}

function readRow(el: HTMLElement): Reading | null {
  const head = el.querySelector<HTMLElement>(':scope > .mid-text-head')
  const tail = el.querySelector<HTMLElement>(':scope > .mid-text-tail')
  if (!head || !tail) return null
  const headText = textNode(head)
  if (!headText) return null
  const room = head.getBoundingClientRect().width
  if (!(room > 0)) return null
  const ellipsis = parseFloat(getComputedStyle(tail, '::before').width)
  const widthTo = (offset: number): number => {
    const range = measuringRange()
    range.setStart(headText, 0)
    range.setEnd(headText, offset)
    return range.getBoundingClientRect().width
  }
  return {
    el, head, tail, room, widthTo, ellipsis,
    text: headText.data,
    rtl: getComputedStyle(el).direction === 'rtl',
  }
}

/**
 * Where the shown prefix ends (px from the head's start): 'fits' when the
 * whole head fits its box, or null if it cannot be measured (the CSS cut
 * then stays).
 */
function planCut({ text, room, widthTo, ellipsis }: Reading): number | 'fits' | null {
  const full = widthTo(text.length)
  if (!(full > 0) || !(ellipsis > 0)) return null
  if (full <= room + FIT_SLACK) return 'fits'
  const boundaries: number[] = []
  let offset = 0
  for (const g of graphemes(text)) {
    offset += g.length
    boundaries.push(offset)
  }
  const cache = new Map<number, number>()
  const widthAt = (i: number): number => {
    let w = cache.get(i)
    if (w === undefined) {
      w = widthTo(boundaries[i])
      cache.set(i, w)
    }
    return w
  }
  const endsInSpace = (i: number): boolean => /\s/.test(text.slice(0, boundaries[i]).slice(-1))
  const cut = chooseMidTextCut(boundaries, widthAt, endsInSpace, room, ellipsis)
  return cut >= 0 ? widthAt(cut) : 0
}
