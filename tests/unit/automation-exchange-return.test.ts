import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'

import {
  ingestKnowledge,
  type KnowledgeDecision,
  type KnowledgeItem,
  type KnowledgeScope,
  readKnowledge,
} from '../../src/context/knowledge/index.js'
import { draftDecisions } from '../../src/modules/automation/maintenance/exchange/decisions.js'
import type {
  CriterionState,
  CriterionView,
  DecisionDraft,
  ExchangeContext,
  Tag,
} from '../../src/modules/automation/maintenance/exchange/model.js'
import { outdatedRecords } from '../../src/modules/automation/maintenance/exchange/outdated.js'
import { suggestRegressions } from '../../src/modules/automation/maintenance/exchange/regressions.js'
import {
  previousRecords,
  tagOf,
  tagText,
} from '../../src/modules/automation/maintenance/exchange/tag.js'
import { loadMaintenance } from '../../src/modules/automation/maintenance/request.js'
import {
  CASE,
  catalog,
  requirement,
  requirements,
  rule,
  SPEC,
  workspace,
} from '../support/maintenance-fixtures.js'

const scope: KnowledgeScope = {
  organization: 'lab',
  product: 'reservas',
  version: '2.0',
  asOf: '2026-12-23',
  sources: ['manual', 'automacao.evidence', 'automacao.test', 'decisions'],
  blind: false,
}
const identity = { organization: 'lab', product: 'reservas', version: '2.0' }
const SECRET = 'sentinel-expected'

interface Options {
  requirement?: object
  extraRequirements?: object[]
  rules?: object[]
}

function item(extra: Partial<KnowledgeItem> & { id: string }): KnowledgeItem {
  return {
    source: 'manual',
    kind: 'document',
    origin: 'manual.md',
    line: 1,
    version: '2.0',
    text: 'Synthetic statement',
    ...extra,
  }
}

function observation(id: string, tag: Tag, extra: Partial<KnowledgeItem> = {}) {
  return item({
    id,
    source: 'automacao.' + tag.kind,
    kind: tag.kind,
    text: tagText(tag) + 'observado sentinel-observed',
    ...extra,
  })
}

const RULE_ITEM = item({ id: 'rule-1', kind: 'rule', text: 'Cancelar devolve as vagas' })

function criterion(
  context: Pick<ExchangeContext, 'view'>,
  state: CriterionState,
  code = 'RES-01',
): CriterionView {
  const found = context.view.items.find(({ id }) => id === 'rule-1')
  const record = found && {
    id: found.id,
    digest: found.digest,
    source: found.source,
    origin: found.origin,
    line: found.line,
  }
  return { rule: code, revision: '3', state, record: record ?? null }
}

async function setup(t: TestContext, options: Options = {}) {
  const w = workspace(t)
  w.save('suite/docs/regras.json', catalog(options.rules ?? [rule()]))
  const list = [
    requirement({ expected: SECRET, ...options.requirement }),
    ...(options.extraRequirements ?? []),
  ]
  w.save('suite/docs/requisitos.json', requirements(list))
  const maintenance = await loadMaintenance(w.root, w.request())
  const run = maintenance.current
  assert.ok(run)
  const [first] = maintenance.requirements.requirements
  assert.ok(first)
  const tag = (kind: 'test' | 'evidence', nature: 'control' | 'divergence') =>
    tagOf(identity, first, kind, nature)
  const load = (): ExchangeContext => {
    const view = { ...readKnowledge(w.root, scope), excluded: [] }
    return {
      request: {
        maintenance: 'qa/manutencao.json',
        scope: 'scope.json',
        catalog: 'catalog.json',
        delivery: 'v1',
        source: 'automacao',
        responsible: 'qa-reservas',
        reviewer: 'revisor',
        links: [],
      },
      maintenance,
      run,
      view,
      revoked: [],
      criteria: new Map([['RES-01', criterion({ view }, 'linked')]]),
    }
  }
  const publish = (...items: KnowledgeItem[]) => {
    ingestKnowledge(w.root, scope, { items })
    return load()
  }
  return { root: w.root, tag, load, publish }
}

/** One linked rule and one divergence record of the current requirement. */
async function diverged(t: TestContext, options: Options = {}) {
  const lab = await setup(t, options)
  const tag = lab.tag('evidence', 'divergence')
  const context = lab.publish(RULE_ITEM, observation('obs-1', tag))
  return { ...lab, tag: lab.tag, divergence: tag, context }
}

function only<T>(list: T[]): T {
  assert.equal(list.length, 1)
  const [first] = list
  assert.ok(first !== undefined)
  return first
}

function complete(draft: DecisionDraft, verdict: 'confirmed' | 'refuted'): KnowledgeDecision {
  return {
    ...draft.item,
    source: 'decisions',
    origin: 'parecer.md',
    line: 1,
    validFrom: scope.asOf,
    validTo: '2027-01-31',
    review: {
      ...draft.item.review,
      reviewedOn: scope.asOf,
      author: 'autor',
      reviewer: draft.reviewer,
      verdict,
      reason: 'Reproduced with fresh synthetic data.',
    },
  }
}

async function decided(t: TestContext, verdict: 'confirmed' | 'refuted', options: Options = {}) {
  const lab = await diverged(t, options)
  const draft = only(draftDecisions(lab.context, previousRecords(lab.context)))
  const context = lab.publish(complete(draft, verdict))
  return { ...lab, draft, context }
}

function suggestions(context: ExchangeContext) {
  return suggestRegressions(context, previousRecords(context))
}

test('A draft cites the whole closure and carries no values', async (t) => {
  const lab = await setup(t)
  const tag = lab.tag('evidence', 'divergence')
  const context = lab.publish(
    item({ id: 'base' }),
    { ...RULE_ITEM, derivedFrom: ['base'] },
    observation('obs-1', tag),
  )
  const draft = only(draftDecisions(context, previousRecords(context)))

  assert.match(
    draft.item.id,
    new RegExp('^parecer-' + tag.effect + '-' + tag.revision + '-[a-f0-9]{12}$', 'u'),
  )
  assert.deepEqual(draft.item.derivedFrom, ['obs-1', 'rule-1'])
  assert.deepEqual(
    draft.item.review.references,
    ['base', 'obs-1', 'rule-1'].map((id) => ({
      id,
      digest: context.view.items.find((entry) => entry.id === id)?.digest,
    })),
  )
  assert.equal(draft.item.review.revision, context.view.revision)
  assert.equal(draft.item.review.verdict, null)
  assert.equal(draft.item.source, null)
  assert.match(draft.item.text, /RES-01 revisão 3 na operação cancelar, campo status/u)
  assert.equal(draft.reviewer, 'revisor')
  assert.equal(JSON.stringify(draft).includes('sentinel'), false)
})

test('No draft without a linked criterion, a current revision or a whole closure', async (t) => {
  const lab = await diverged(t)
  const { context } = lab
  const previous = previousRecords(context)
  const drafts = (extra: Partial<ExchangeContext>, records = previous) =>
    draftDecisions({ ...context, ...extra }, records)

  for (const state of ['changed', 'unavailable', 'conflict', 'unlinked', 'not-a-rule'] as const)
    assert.deepEqual(
      drafts({ criteria: new Map([['RES-01', criterion(context, state)]]) }),
      [],
      state,
    )
  assert.deepEqual(drafts({ criteria: new Map() }), [])
  const unrecorded = { ...criterion(context, 'linked'), record: null }
  assert.deepEqual(drafts({ criteria: new Map([['RES-01', unrecorded]]) }), [])

  const items = context.view.items
  const without = items.filter(({ id }) => id !== 'rule-1')
  assert.deepEqual(drafts({ view: { ...context.view, items: without } }), [])
  const stale = items.map((entry) => ({ ...entry, stale: entry.id === 'rule-1' }))
  assert.deepEqual(drafts({ view: { ...context.view, items: stale } }), [])

  const older = previous.map((entry) => ({
    ...entry,
    tag: { ...entry.tag, revision: '1'.repeat(8) },
  }))
  assert.deepEqual(drafts({}, older), [])
  assert.deepEqual(
    drafts(
      {},
      previous.map((entry) => ({ ...entry, stale: true })),
    ),
    [],
  )
  const control = previous.map((entry) => ({
    ...entry,
    tag: { ...entry.tag, nature: 'control' as const },
  }))
  assert.deepEqual(drafts({}, control), [])
})

test('Records of one proposition share a draft and different effects do not', async (t) => {
  const other = requirement({ id: 'RES-01-B', field: 'vagas', expected: SECRET })
  const lab = await setup(t, { extraRequirements: [other] })
  const tag = lab.tag('evidence', 'divergence')
  const context = lab.load()
  const second = context.maintenance.requirements.requirements[1]
  assert.ok(second)
  const otherTag = tagOf(identity, second, 'evidence', 'divergence')
  const published = lab.publish(
    RULE_ITEM,
    observation('obs-2', tag, { line: 2 }),
    observation('obs-1', tag),
    observation('obs-3', otherTag, { line: 3 }),
  )
  const drafts = draftDecisions(published, previousRecords(published))

  assert.equal(drafts.length, 2)
  const first = drafts.find((draft) => draft.item.id.includes(tag.effect))
  assert.deepEqual(first?.item.derivedFrom, ['obs-1', 'rule-1'])

  assert.ok(first)
  const after = lab.publish(complete(first, 'confirmed'))
  const remaining = only(draftDecisions(after, previousRecords(after)))
  assert.ok(remaining.item.id.includes(otherTag.effect))
})

test('The collection refuses a draft until an independent reviewer completes it', async (t) => {
  const lab = await diverged(t)
  const draft = only(draftDecisions(lab.context, previousRecords(lab.context)))
  const raw: string = JSON.stringify({ items: [draft.item] })

  assert.throws(() => ingestKnowledge(lab.root, scope, JSON.parse(raw)))
  assert.equal(lab.load().view.revision, lab.context.view.revision)

  const after = lab.publish(complete(draft, 'confirmed'))
  assert.deepEqual(draftDecisions(after, previousRecords(after)), [])
  const result = only(suggestions(after))
  const decision = after.view.items.find(({ id }) => id === draft.item.id)

  assert.equal(result.action, 'protect-regression')
  assert.equal(result.requirement, 'RES-01-A')
  assert.equal(result.revision, '3')
  assert.deepEqual(result.cases, [{ id: CASE, spec: SPEC }])
  assert.deepEqual(result.effect, {
    operation: 'cancelar',
    condition: 'reserva paga',
    step: 'readback',
    stage: 'persistence',
    target: 'reserva',
    field: 'status',
  })
  assert.deepEqual(result.source, {
    id: draft.item.id,
    digest: decision?.digest,
    source: 'decisions',
    origin: 'parecer.md',
    line: 1,
  })
  assert.equal(result.protects, ('Divergência confirmada em ' + draft.item.id).slice(0, 120))
  assert.equal(result.expected, 'author-must-derive-from-rule')
  assert.match(result.nextStep, /Nada foi alterado/u)
  assert.equal(JSON.stringify(result).includes('sentinel'), false)
})

test('The verdict and the existing protection select the action', async (t) => {
  const refuted = await decided(t, 'refuted')
  const rejected = only(suggestions(refuted.context))
  assert.equal(rejected.action, 'review-expectation')
  assert.equal(rejected.protects, null)

  const guarded = await decided(t, 'confirmed', { requirement: { protects: 'Estorno' } })
  const kept = only(suggestions(guarded.context))
  assert.equal(kept.action, 'keep-protection')
  assert.equal(kept.protects, 'Estorno')
})

test('A decision about another revision or an unlinked rule needs a new review', async (t) => {
  const lab = await decided(t, 'confirmed')
  const { context } = lab
  const previous = previousRecords(context)
  const older = previous.map((entry) => ({
    ...entry,
    tag: { ...entry.tag, revision: '1'.repeat(8) },
  }))
  assert.equal(only(suggestRegressions(context, older)).action, 'repeat-review')

  const conflict = new Map([['RES-01', criterion(context, 'conflict')]])
  const unlinked = only(suggestRegressions({ ...context, criteria: conflict }, previous))
  assert.equal(unlinked.action, 'repeat-review')
  assert.equal(unlinked.protects, null)

  const removed = previous.map((entry) => ({
    ...entry,
    tag: { ...entry.tag, effect: '0'.repeat(16) },
  }))
  assert.deepEqual(suggestRegressions(context, removed), [])
})

test('Only an active decision that cites a divergence record suggests a regression', async (t) => {
  const lab = await decided(t, 'confirmed')
  const { context } = lab
  const previous = previousRecords(context)
  const control = previous.map((entry) => ({
    ...entry,
    tag: { ...entry.tag, nature: 'control' as const },
  }))
  assert.deepEqual(suggestRegressions(context, control), [])

  const items = context.view.items.map((entry) => ({ ...entry, stale: entry.kind === 'decision' }))
  assert.deepEqual(
    suggestRegressions({ ...context, view: { ...context.view, items } }, previous),
    [],
  )

  const uncited = context.view.items.map(({ derivedFrom, review, ...entry }) => ({
    ...entry,
    ...(entry.kind !== 'decision' && { ...(derivedFrom && { derivedFrom }), review }),
  }))
  const bare = { ...context, view: { ...context.view, items: uncited } }
  assert.deepEqual(suggestRegressions(bare, previous), [])
  assert.equal(draftDecisions(bare, previous).length, 1)
})

test('A decision that cites unrelated records suggests nothing', async (t) => {
  const lab = await setup(t)
  const tag = lab.tag('evidence', 'divergence')
  const first = lab.publish(RULE_ITEM, observation('obs-1', tag))
  const draft = only(draftDecisions(first, previousRecords(first)))
  const [reference] = draft.item.review.references.filter(({ id }) => id === 'rule-1')
  assert.ok(reference)
  const decision = complete(draft, 'confirmed')
  const context = lab.publish({
    ...decision,
    derivedFrom: ['rule-1'],
    review: { ...decision.review, target: 'rule-1', references: [reference] },
  })

  assert.deepEqual(suggestions(context), [])
  assert.equal(draftDecisions(context, previousRecords(context)).length, 1)
})

test('A forged tag outside the prefix or in a rule grounds nothing', async (t) => {
  const lab = await setup(t)
  const tag = lab.tag('evidence', 'divergence')
  const context = lab.publish(
    RULE_ITEM,
    observation('forged-source', tag, { source: 'manual' }),
    observation('forged-rule', tag, { kind: 'rule', line: 2 }),
  )
  const previous = previousRecords(context)

  assert.deepEqual(previous, [])
  assert.deepEqual(outdatedRecords(context, previous, []), [])
  assert.deepEqual(draftDecisions(context, previous), [])
  assert.deepEqual(suggestRegressions(context, previous), [])
})

test('Reviewed criteria ask to revise or create requirements', async (t) => {
  const second = rule({ code: 'RES-02', name: 'liberaVagas' })
  const lab = await setup(t, {
    rules: [rule(), second],
    extraRequirements: [
      requirement({ id: 'RES-01-B', field: 'vagas', protects: 'Estorno', expected: SECRET }),
    ],
  })
  const context = lab.publish(RULE_ITEM)
  const changed = criterion(context, 'changed')
  const linked = criterion(context, 'linked', 'RES-02')
  const criteria = new Map([
    ['RES-02', linked],
    ['RES-01', changed],
  ])
  const result = suggestions({ ...context, criteria })

  assert.deepEqual(
    result.map(({ rule: code, requirement: id, action, protects }) => [code, id, action, protects]),
    [
      ['RES-01', 'RES-01-A', 'revise-requirement', null],
      ['RES-01', 'RES-01-B', 'revise-requirement', 'Estorno'],
      ['RES-02', null, 'create-requirement', null],
    ],
  )
  assert.equal(result[2]?.effect, null)
  assert.deepEqual(result[2]?.cases, [{ id: CASE, spec: SPEC }])
  assert.deepEqual(result[2]?.source, linked.record)
  assert.equal(JSON.stringify(result).includes('sentinel'), false)

  const withheld = new Map([
    ['RES-01', { ...changed, record: null }],
    ['RES-02', { ...linked, state: 'conflict' as const }],
  ])
  assert.deepEqual(suggestions({ ...context, criteria: withheld }), [])
  const unknown = new Map([['RES-09', { ...changed, rule: 'RES-09' }]])
  assert.deepEqual(suggestions({ ...context, criteria: unknown }), [])
  const uncataloged = new Map([['RES-09', { ...linked, rule: 'RES-09' }]])
  const orphan = only(suggestions({ ...context, criteria: uncataloged }))
  assert.deepEqual(orphan.cases, [])
})
