import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'

import { ingestKnowledge, type KnowledgeItem } from '../../src/context/knowledge/index.js'
import { present } from './fixtures.js'
import { API, day, linkWorkspace, refusal } from './performance-link.js'

/** Fields required besides the one that the workspace of a single criterion already has. */
const EXTRA_FIELDS = ['summary.count', 'currency']

/** Only sources with records, so the grant has no gap that could make the coverage uncertain. */
const SOURCES = ['rules', 'reviews', 'more-rules', 'more-reviews']

const REVIEW = 'review-more'

type Workspace = Awaited<ReturnType<typeof linkWorkspace>>

/** Store one approved rule per field and return what the map has to cite. */
function approveFields({ root, knowledge }: Workspace, fields: readonly string[]) {
  const scope = { ...knowledge.scope, sources: SOURCES }
  const rules = fields.map((field, index): KnowledgeItem => ({
    kind: 'rule',
    id: `more-rule-${index + 1}`,
    source: 'more-rules',
    origin: 'more-rules.md',
    line: index + 1,
    version: scope.version,
    text: `Listed orders keep the agreed value ${index + 1}`,
    claim: { key: `response-field:${API}#${field}`, value: 'required' },
  }))
  const view = ingestKnowledge(root, scope, { items: rules })
  const references = rules.map(({ id }) => ({
    id,
    digest: present(view.items.find((item) => item.id === id)).digest,
  }))
  const decision: KnowledgeItem = {
    kind: 'decision',
    id: REVIEW,
    source: 'more-reviews',
    origin: 'more-reviews.md',
    line: 1,
    version: scope.version,
    text: 'Review of the other listed values',
    derivedFrom: rules.map(({ id }) => id),
    validFrom: scope.asOf,
    validTo: day(1),
    review: {
      organization: scope.organization,
      product: scope.product,
      revision: view.revision,
      reviewedOn: scope.asOf,
      author: 'marina',
      reviewer: 'helena',
      verdict: 'confirmed',
      reason: 'Compared with the accepted requirement',
      references,
    },
  }
  ingestKnowledge(root, scope, { items: [decision] })
  return rules.map(({ id, text }, index) => ({
    id,
    text,
    digest: present(references[index]).digest,
  }))
}

/**
 * Workspace whose link of schema 2 covers three approved fields of the same operation, each one
 * with its criterion and its reference in the map.
 */
export async function fieldSetWorkspace(t: TestContext, extra: readonly string[] = EXTRA_FIELDS) {
  const lab = await linkWorkspace(t)
  const approved = approveFields(lab, extra)
  lab.change('grant.json', { sources: SOURCES })
  lab.change('map.json', {
    criteria: [
      lab.criterion,
      ...approved.map(({ id, text }) => ({ ...lab.criterion, id, expected: text })),
    ],
    knowledge: {
      scopeFile: 'grant.json',
      references: [
        {
          criterion: 'amount',
          item: 'amount-rule',
          decision: 'review-1',
          digest: lab.knowledge.digest,
        },
        ...approved.map(({ id, digest }) => ({
          criterion: id,
          item: id,
          decision: REVIEW,
          digest,
        })),
      ],
    },
  })
  /** Rewrite the link of schema 2 with some of its fields changed. */
  const link = (fields: Record<string, unknown> = {}) =>
    lab.change('link.json', {
      schema: 2,
      request: undefined,
      api: undefined,
      scopeFile: 'grant.json',
      operations: [API],
      ...fields,
    })
  link()
  const ignore = (ignorar: readonly string[]) => lab.change('requests.json', { ignorar })
  return { ...lab, link, ignore, suggest: () => suggest(lab) }
}

const LINKED = ['--api', API, '--equivalencia', 'requests.json', '--vinculo', 'link.json']

/** Ask for the exclusions to take out, with the arguments of the preview. */
export const suggest = ({ run }: Pick<Workspace, 'run'>, extra: string[] = []) =>
  run(['sugerir-exclusoes', ...LINKED, ...extra])

/** The message of a refusal, which cannot repeat any of the fields either. */
export async function setRefusal(root: string, command: Promise<string>): Promise<string> {
  const message = await refusal(root, command)
  for (const name of [...EXTRA_FIELDS, 'summary', 'updatedAt'])
    assert.ok(!message.includes(name), 'Refusal leaked ' + name)
  return message
}
