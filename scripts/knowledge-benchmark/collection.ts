import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  ingestKnowledge,
  type KnowledgeDecision,
  type KnowledgeItem,
  type KnowledgeScope,
  type KnowledgeView,
} from '../../src/context/knowledge/index.js'
import { applyPreview, preview, readCollection } from '../../src/context/knowledge/onboarding.js'
import { requireThat } from '../../src/core/shared/assertions.js'
import type { Exercise } from './cases.js'

const catalog = 'catalog.json'

function line(exercise: Exercise, number: number) {
  const body = exercise.lines[number - 1]
  requireThat(body, 'Missing synthetic line')
  return body
}

function decision(exercise: Exercise, view: KnowledgeView, negative: boolean): KnowledgeDecision {
  const { organization, product, version, revision, asOf } = view
  const indirect = exercise.variant === 'summary'
  const number = (indirect ? 3 : 2) + Number(negative)
  const target = negative && indirect ? 'summary' : 'rule'
  const references = view.items
    .filter((item) => item.id === 'rule' || item.id === target)
    .map(({ id, digest }) => ({ id, digest }))
  return {
    id: negative ? 'challenge' : 'approval',
    source: 'reviews',
    origin: 'manual',
    line: number,
    version,
    kind: 'decision',
    text: line(exercise, number),
    derivedFrom: [target],
    validFrom: asOf,
    validTo: '2027-01-01',
    review: {
      organization,
      product,
      revision,
      reviewedOn: asOf,
      author: 'writer',
      reviewer: 'reader',
      verdict: negative ? 'refuted' : 'confirmed',
      reason: line(exercise, number),
      references,
    },
  }
}

function reviewed(root: string, scope: KnowledgeScope, exercise: Exercise) {
  const base = { source: 'manual', origin: 'manual', version: scope.version }
  const items: KnowledgeItem[] = [
    {
      ...base,
      id: 'rule',
      kind: 'rule',
      text: line(exercise, 1),
      line: 1,
      claim: { key: 'policy', value: 'active' },
    },
  ]
  if (exercise.variant === 'summary')
    items.push({
      ...base,
      id: 'summary',
      kind: 'document',
      text: line(exercise, 2),
      line: 2,
      derivedFrom: ['rule'],
    })
  if (exercise.variant === 'summary')
    for (const [index, text] of exercise.lines.slice(4).entries())
      items.push({ ...base, id: `line-${index + 5}`, kind: 'rule', text, line: index + 5 })
  const view = ingestKnowledge(root, scope, { items })
  ingestKnowledge(root, scope, {
    items: [decision(exercise, view, false), decision(exercise, view, true)],
  })
  return scope.sources.map((id) => ({ id, kind: 'stored' }))
}

function files(root: string, exercise: Exercise) {
  mkdirSync(join(root, 'inputs'))
  const path = 'inputs/manual.txt'
  writeFileSync(join(root, path), exercise.lines.join('\n'))
  return [
    {
      id: 'manual',
      kind: 'rule',
      path,
      component: 'web',
      revision: 'r1',
      ...(exercise.variant === 'expired' ? { validTo: '2025-12-31' } : {}),
    },
  ]
}

/** Build a fresh synthetic product in an empty temporary QA workspace. */
export function collection(root: string, exercise: Exercise) {
  const opinions = exercise.variant === 'summary' || exercise.variant === 'direct'
  const scope: KnowledgeScope = {
    organization: 'sample',
    product: 'shop',
    version: '2',
    asOf: '2026-12-24',
    sources: opinions ? ['manual', 'reviews'] : ['manual'],
    blind: false,
  }
  if (exercise.variant === 'other-tenant') {
    ingestKnowledge(
      root,
      { ...scope, organization: 'elsewhere' },
      {
        items: [
          {
            id: 'foreign',
            source: 'manual',
            kind: 'rule',
            origin: 'manual',
            line: 1,
            version: '2',
            text: 'Limite diário 900.',
          },
        ],
      },
    )
  }
  const sources = opinions ? reviewed(root, scope, exercise) : files(root, exercise)
  const { organization, product, version } = scope
  writeFileSync(
    join(root, catalog),
    JSON.stringify({ products: [{ organization, product, version, name: 'Shop', sources }] }),
  )
  if (!opinions) {
    const { token } = preview(root, scope, catalog)
    requireThat(token, 'Incomplete synthetic batch')
    applyPreview(root, scope, catalog, token)
  }
  return { scope, read: () => readCollection(root, scope, catalog) }
}
