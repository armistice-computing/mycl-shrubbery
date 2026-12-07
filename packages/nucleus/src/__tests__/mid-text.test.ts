import { describe, expect, it } from 'vitest'
import { render } from 'lit'
import { chooseMidTextCut, midEllipsize, midText, splitMidText } from '../mid-text.js'

describe('splitMidText', () => {
  it('keeps a whole last word as the tail', () => {
    expect(splitMidText('Mobile Mycl + sync — investigation (2026-11-29)')).toEqual({
      head: 'Mobile Mycl + sync — investigation ',
      tail: '(2026-11-29)',
    })
    expect(splitMidText('notes on Maximos Ambigua chapter 7').tail).toBe('chapter 7')
  })

  it('falls back to punctuation, then to five characters', () => {
    expect(splitMidText('a-very-long-file-name-report.pdf').tail).toBe('report.pdf')
    expect(splitMidText('abcdefghijklmnopqrstuvwxyz').tail).toBe('vwxyz')
  })

  it('does not split a short name', () => {
    expect(splitMidText('Inbox')).toEqual({ head: 'Inbox', tail: '' })
    expect(splitMidText('')).toEqual({ head: '', tail: '' })
  })

  it('never splits inside an emoji', () => {
    const { tail } = splitMidText('Garden planning 2027 👩‍🌾👩‍🌾')
    expect(tail.startsWith('‍')).toBe(false)
    expect(tail).toContain('👩‍🌾')
  })

  it('joins back to the whole name', () => {
    for (const t of ['What Has Become Important', 'x'.repeat(40), 'Tag rework — todo tags and a whole-graph todo list on Home']) {
      const { head, tail } = splitMidText(t)
      expect(head + tail).toBe(t)
    }
  })
})

describe('splitMidText whitespace', () => {
  it('never ends in blanks or carries a line break', () => {
    expect(splitMidText('hello world          ')).toEqual({ head: 'hello ', tail: 'world' })
    expect(splitMidText('foo bar baz   \n  qux quux').tail).toBe('qux quux')
    expect(splitMidText('      ')).toEqual({ head: '', tail: '' })
  })
})

describe('midEllipsize', () => {
  it('leaves a name that fits', () => {
    expect(midEllipsize('Short', 16)).toBe('Short')
  })
  it('cuts the middle to the budget', () => {
    const out = midEllipsize('Mobile Mycl + sync — investigation (2026-11-29)', 24)
    expect(out).toBe('Mobile Mycl…(2026-11-29)')
    expect(Array.from(out).length).toBeLessThanOrEqual(24)
  })
  it('never exceeds a tiny budget', () => {
    expect(midEllipsize('abcdef', 1)).toBe('…')
    expect(Array.from(midEllipsize('abcdef', 2)).length).toBeLessThanOrEqual(2)
  })
  it('cuts the end when the budget is too small for a tail', () => {
    expect(midEllipsize('Mobile Mycl + sync — investigation (2026-11-29)', 10)).toBe('Mobile My…')
  })
})

describe('midText', () => {
  it('renders the head and tail as two light-DOM spans', () => {
    const host = document.createElement('div')
    render(midText('Mobile Mycl + sync — investigation (2026-11-29)'), host)
    expect(host.querySelector('.mid-text-tail')?.textContent).toBe('(2026-11-29)')
    expect(host.textContent).toBe('Mobile Mycl + sync — investigation (2026-11-29)')
  })
  it('renders a short name whole', () => {
    const host = document.createElement('div')
    render(midText('Inbox'), host)
    expect(host.querySelector('.mid-text-tail')).toBeNull()
    expect(host.textContent).toBe('Inbox')
  })
})

describe('chooseMidTextCut', () => {
  // 'Readme pack — p' with every character 10px wide; the ellipsis is 8px.
  const text = 'Readme pack — p'
  const boundaries = Array.from(text, (_, i) => i + 1)
  const widthAt = (i: number) => (i + 1) * 10
  const endsInSpace = (i: number) => /\s/.test(text[i])

  it('takes the longest prefix that fits with the ellipsis', () => {
    // 98px of room: 9 characters (90px) + 8px fits, 10 does not.
    expect(chooseMidTextCut(boundaries, widthAt, endsInSpace, 98, 8)).toBe(8)
  })
  it('never leaves a space before the ellipsis', () => {
    // 'Readme pack ' (12 chars, 120px) fits in 128, but ends in a space.
    const cut = chooseMidTextCut(boundaries, widthAt, endsInSpace, 128, 8)
    expect(text.slice(0, boundaries[cut])).toBe('Readme pack')
  })
  it('allows a quarter pixel of rounding', () => {
    expect(chooseMidTextCut(boundaries, widthAt, endsInSpace, 97.8, 8)).toBe(8)
  })
  it('returns -1 when not even one character fits', () => {
    expect(chooseMidTextCut(boundaries, widthAt, endsInSpace, 12, 8)).toBe(-1)
  })
})
