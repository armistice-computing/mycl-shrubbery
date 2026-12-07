import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_WIRE_PREDICATE_NAME,
  DEFAULT_WIRE_PREDICATE_URI,
  MNEMO_NS,
  PREDICATE_GROUPS,
  getAllWirePredicates,
  getWireFamily,
  getWirePredicateCategory,
  getWirePredicateLabel,
  normalizeWirePredicateUri,
} from '../wire-predicates.js'

describe('wire families', () => {
  it('sorts predicates into judgment, record and dream as gardend does', () => {
    expect(getWireFamily('supports')).toBe('judgment')
    expect(getWireFamily('http://mnemosyne.ai/vocab#relatedTo')).toBe('judgment')
    expect(getWireFamily('cites')).toBe('record')
    expect(getWireFamily('http://mnemosyne.ai/vocab#recalls')).toBe('record')
    expect(getWireFamily('authoredBy')).toBe('record')
    expect(getWireFamily('dreamtOf')).toBe('dream')
    expect(getWirePredicateLabel('dreamtOf')).toBe('dreamt of')
    expect(getWirePredicateLabel('authoredBy')).toBe('is authored by')
    // Neither family is offered for a person to choose.
    expect(getAllWirePredicates().some(p => /dreamtOf|cites|recalls|authoredBy/.test(p.uri))).toBe(false)
  })
})

describe('wire predicate taxonomy', () => {
  it('keeps the Garden predicate groups and default relation label in one pure module', () => {
    expect(Object.keys(PREDICATE_GROUPS)).toEqual(['Ground', 'Critique', 'Genesis', 'Structure'])
    expect(getAllWirePredicates().map((p) => p.uri)).toContain(`${MNEMO_NS}supports`)
    expect(getWirePredicateLabel(DEFAULT_WIRE_PREDICATE_URI)).toBe('is related to')
    expect(getWirePredicateLabel(DEFAULT_WIRE_PREDICATE_NAME)).toBe('is related to')
  })

  it('normalizes bare names, known URIs, legacy URIs, and unknown camel-case predicates', () => {
    expect(normalizeWirePredicateUri('supports')).toBe(`${MNEMO_NS}supports`)
    expect(getWirePredicateCategory(`${MNEMO_NS}supports`)).toBe('Critique')
    expect(getWirePredicateLabel(`${MNEMO_NS}partOf`)).toBe('is part of')
    expect(getWirePredicateLabel(`${MNEMO_NS}newPredicateKind`)).toBe('new predicate kind')
  })
})

// gardend's own list (src-tauri/src/wire_predicates.rs) is the one source:
// its comment asks that this table change with it. Read it from the garden
// checkout beside the shrubbery worktrees (GARDEN_CHECKOUT overrides); the
// check is skipped where no garden checkout is near.
const HERE = dirname(fileURLToPath(import.meta.url))
const GARDEN_WIRE_PREDICATES = [
  process.env.GARDEN_CHECKOUT,
  resolve(HERE, '../../../../../mycl'),
  resolve(HERE, '../../../../../garden'),
]
  .filter((path): path is string => Boolean(path))
  .map(path => resolve(path, 'src-tauri/src/wire_predicates.rs'))
  .find(path => existsSync(path))

function gardenWireTaxonomy(source: string) {
  const groupsBlock = source.slice(source.indexOf('WIRE_PREDICATE_GROUPS'), source.indexOf('];', source.indexOf('WIRE_PREDICATE_GROUPS')))
  const questions = new Map([...groupsBlock.matchAll(/\("(\w+)",\s*"([^"]+)"\)/g)].map(m => [m[1]!, m[2]!]))
  const predicates = [...source.matchAll(/WirePredicate \{ name: "(\w+)", label: "([^"]+)", category: "(\w+)", description: "([^"]*)" \}/g)]
    .map(m => ({ name: m[1]!, label: m[2]!, category: m[3]!, description: m[4]! }))
  const recordLine = source.match(/((?:"\w+"\s*\|\s*)*"\w+")\s*=>\s*WireFamily::Record/)
  const record = recordLine ? [...recordLine[1]!.matchAll(/"(\w+)"/g)].map(m => m[1]!) : []
  return { questions, predicates, record }
}

describe.skipIf(!GARDEN_WIRE_PREDICATES)('wire kinds match gardend (garden wire_predicates.rs)', () => {
  const garden = gardenWireTaxonomy(GARDEN_WIRE_PREDICATES ? readFileSync(GARDEN_WIRE_PREDICATES, 'utf8') : '')

  it('reads the fourteen kinds and their groups from the garden source', () => {
    expect(garden.predicates).toHaveLength(14)
    expect(garden.questions.size).toBeGreaterThanOrEqual(4)
    expect(garden.record.length).toBeGreaterThan(0)
  })

  it('offers exactly the same kinds, with the same labels and descriptions', () => {
    const window = getAllWirePredicates().map(p => ({ name: p.uri.slice(MNEMO_NS.length), label: p.label, description: p.description ?? '' }))
    expect(window.map(p => p.name).sort()).toEqual(garden.predicates.map(p => p.name).sort())
    for (const kind of garden.predicates) {
      expect(window.find(p => p.name === kind.name), kind.name).toEqual({ name: kind.name, label: kind.label, description: kind.description })
    }
  })

  it('puts each kind in the same group, and asks each group the same question', () => {
    for (const kind of garden.predicates) {
      if (kind.name === DEFAULT_WIRE_PREDICATE_NAME) {
        // The default kind sits outside the wheel's groups in the window.
        const inAGroup = Object.values(PREDICATE_GROUPS).some(def => def.predicates.some(p => p.uri === `${MNEMO_NS}${kind.name}`))
        expect(inAGroup, kind.name).toBe(false)
        continue
      }
      expect(PREDICATE_GROUPS[kind.category]?.predicates.map(p => p.uri), kind.name).toContain(`${MNEMO_NS}${kind.name}`)
    }
    for (const [group, def] of Object.entries(PREDICATE_GROUPS)) {
      expect(def.description, group).toBe(garden.questions.get(group))
    }
  })

  it('counts the same kinds as record (provenance) wires', () => {
    for (const name of garden.record) expect(getWireFamily(name), name).toBe('record')
    for (const kind of garden.predicates) expect(getWireFamily(kind.name), kind.name).toBe('judgment')
  })
})
