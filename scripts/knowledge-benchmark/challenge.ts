import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  ingestKnowledge,
  type KnowledgeItem,
  type KnowledgeScope,
  type KnowledgeView,
} from '../../src/context/knowledge/index.js'
import { applyPreview, preview, readCollection } from '../../src/context/knowledge/onboarding.js'
import { requireThat } from '../../src/core/shared/assertions.js'
import { type Challenge, glossaryLine } from './challenge-input.js'
import { collection } from './collection.js'

export { type Challenge, parseChallenge } from './challenge-input.js'

const catalog = 'catalog.json'

interface Source {
  id: string
  kind: 'rule' | 'document'
  lines: string[]
  validTo?: string
}

function grant(sources: string[], organization = 'sample'): KnowledgeScope {
  const identity = { organization, product: 'shop', version: '2' }
  return { ...identity, asOf: '2026-12-24', sources, blind: false }
}

function publish(root: string, scope: KnowledgeScope, sources: object[]) {
  const { organization, product, version } = scope
  const entry = { organization, product, version, name: 'Shop', sources }
  writeFileSync(join(root, catalog), JSON.stringify({ products: [entry] }))
}

function opened(root: string, scope: KnowledgeScope) {
  return { scope, read: () => readCollection(root, scope, catalog) }
}

/** Blank the other lines so every source keeps the global line numbers. */
function keep(lines: string[], belongs: (line: number) => boolean) {
  return lines.map((body, index) => (belongs(index + 1) ? body : ''))
}

function arrange({ lines, split, expired = [], glossary }: Challenge): Source[] {
  if (split !== undefined)
    return [
      { id: 'manual', kind: 'rule', lines: keep(lines, (line) => line <= split) },
      { id: 'annex', kind: 'rule', lines: keep(lines, (line) => line > split) },
    ]
  if (glossary)
    return [
      { id: 'manual', kind: 'rule', lines },
      { id: 'glossary', kind: 'document', lines: glossary.map(glossaryLine) },
    ]
  return [
    { id: 'manual', kind: 'rule', lines: keep(lines, (line) => !expired.includes(line)) },
    {
      id: 'archive',
      kind: 'rule',
      lines: keep(lines, (line) => expired.includes(line)),
      validTo: '2025-12-31',
    },
  ]
}

function managed(root: string, exercise: Challenge) {
  // An empty file is not a source, for example when every line has expired.
  const sources = arrange(exercise).filter(({ lines }) => lines.some(Boolean))
  const scope = grant(sources.map(({ id }) => id))
  mkdirSync(join(root, 'inputs'))
  const entries = sources.map(({ lines, ...source }) => {
    const path = `inputs/${source.id}.txt`
    writeFileSync(join(root, path), lines.join('\n'))
    return { ...source, path, component: 'web', revision: 'r1' }
  })
  publish(root, scope, entries)
  const { token } = preview(root, scope, catalog)
  requireThat(token, 'Incomplete synthetic batch')
  applyPreview(root, scope, catalog, token)
  return opened(root, scope)
}

function records(lines: string[], rivals: number[] = []): KnowledgeItem[] {
  return lines.map((body, index) => {
    const line = index + 1
    return {
      id: `line-${line}`,
      source: 'manual',
      kind: 'rule',
      origin: 'manual',
      line,
      version: '2',
      text: body,
      // The line is its own value, so the claim adds no searchable word that the input lacks.
      ...(rivals.includes(line) && { claim: { key: 'policy', value: body } }),
    }
  })
}

function disputed(root: string, { lines, rivals }: Challenge) {
  const scope = grant(['manual'])
  ingestKnowledge(root, scope, { items: records(lines, rivals) })
  publish(root, scope, [{ id: 'manual', kind: 'stored' }])
  return opened(root, scope)
}

function build(root: string, exercise: Challenge) {
  if (exercise.review) return collection(root, { ...exercise, variant: 'summary' })
  if (exercise.rivals) return disputed(root, exercise)
  if (exercise.foreign) {
    const other = grant(['manual'], 'elsewhere')
    ingestKnowledge(root, other, { items: records(exercise.foreign) })
  }
  const { split, expired, glossary } = exercise
  return split || expired || glossary ? managed(root, exercise) : collection(root, exercise)
}

/** Every current line must be visible exactly as supplied, with nothing expired or foreign. */
function verifyView(view: KnowledgeView, { lines, expired = [], glossary }: Challenge) {
  const visible = view.items.filter((item) => !glossary || item.source !== 'glossary')
  requireThat(
    visible.every((item) => item.text === lines[item.line - 1] && !expired.includes(item.line)),
    'Unexpected line in the synthetic view',
  )
  const found = new Set(visible.map((item) => item.line))
  requireThat(found.size === lines.length - expired.length, 'Incomplete synthetic view')
}

/** Build one validated exercise in an empty temporary QA workspace. */
export function challengeCollection(root: string, exercise: Challenge) {
  const built = build(root, exercise)
  verifyView(built.read(), exercise)
  return built
}
