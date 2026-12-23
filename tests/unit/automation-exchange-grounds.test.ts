import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'

import {
  ingestKnowledge,
  type KnowledgeDecision,
  type KnowledgeItem,
  type KnowledgeRecord,
  type KnowledgeScope,
  readKnowledge,
} from '../../src/context/knowledge/index.js'
import { assessCriterion } from '../../src/modules/automation/maintenance/exchange/criteria.js'
import { draftDecisions } from '../../src/modules/automation/maintenance/exchange/decisions.js'
import type {
  DecisionDraft,
  ExchangeContext,
} from '../../src/modules/automation/maintenance/exchange/model.js'
import { suggestRegressions } from '../../src/modules/automation/maintenance/exchange/regressions.js'
import {
  previousRecords,
  tagOf,
  tagText,
} from '../../src/modules/automation/maintenance/exchange/tag.js'
import { loadMaintenance } from '../../src/modules/automation/maintenance/request.js'
import { requirement, requirements, workspace } from '../support/maintenance-fixtures.js'

const scope: KnowledgeScope = {
  organization: 'lab',
  product: 'reservas',
  version: '2.0',
  asOf: '2026-12-23',
  sources: ['manual', 'automacao.evidence', 'decisions'],
  blind: false,
}

function item(id: string, extra: Partial<KnowledgeItem> = {}): KnowledgeItem {
  const base = { source: 'manual', kind: 'rule' as const, origin: 'manual.md', line: 1 }
  return { id, ...base, version: '2.0', text: 'Synthetic statement ' + id, ...extra }
}

const RULES = [item('rule-1'), item('rule-2', { line: 2 })]

/** Two requirements of one rule, so that there are two effects, X (status) and Y (vagas). */
async function setup(t: TestContext) {
  const w = workspace(t)
  const list = [requirement(), requirement({ id: 'RES-01-B', field: 'vagas' })]
  w.save('suite/docs/requisitos.json', requirements(list))
  const maintenance = await loadMaintenance(w.root, w.request())
  const run = maintenance.current
  assert.ok(run)
  const observe = (id: string, index: 0 | 1, extra: Partial<KnowledgeItem> = {}) => {
    const target = maintenance.requirements.requirements[index]
    assert.ok(target)
    const tag = tagOf(scope, target, 'evidence', 'divergence')
    const text = tagText(tag) + 'observado sentinel-observed'
    return item(id, { source: 'automacao.evidence', kind: 'evidence', text, ...extra })
  }
  /** The context when the suite rule is linked to the given knowledge record. */
  const load = (linked = 'rule-1'): ExchangeContext => {
    const view = { ...readKnowledge(w.root, scope), excluded: [] }
    const digest = view.items.find(({ id }) => id === linked)?.digest ?? ''
    const link = { rule: 'RES-01', revision: '3', record: linked, digest }
    const criterion = assessCriterion({ code: 'RES-01', revision: '3' }, link, view)
    const request = {
      ...{ maintenance: 'm.json', scope: 's.json', catalog: 'c.json', delivery: 'v1' },
      ...{ source: 'automacao', responsible: 'qa-reservas', reviewer: 'revisor', links: [link] },
    }
    const criteria = new Map([['RES-01', criterion]])
    return { request, maintenance, run, view, revoked: [], criteria }
  }
  const publish = (...items: KnowledgeItem[]) => {
    ingestKnowledge(w.root, scope, { items })
    return load()
  }
  return { observe, load, publish }
}

const drafts = (context: ExchangeContext) => draftDecisions(context, previousRecords(context))

function actions(context: ExchangeContext) {
  return suggestRegressions(context, previousRecords(context)).map((entry) => [
    entry.requirement,
    entry.action,
  ])
}

function draftOf(context: ExchangeContext, parent: string): DecisionDraft {
  const found = drafts(context).find(({ item: { derivedFrom } }) => derivedFrom.includes(parent))
  assert.ok(found)
  return found
}

function complete(
  draft: DecisionDraft,
  verdict: 'confirmed' | 'refuted' = 'confirmed',
): KnowledgeDecision {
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

/** A decision that the reviewer rebuilt over some of the drafted parents and citations. */
function narrowed(draft: DecisionDraft, parents: string[], cited: string[]): KnowledgeDecision {
  const decision = complete(draft)
  const references = decision.review.references.filter(({ id }) => cited.includes(id))
  const review = { ...decision.review, references }
  return { ...decision, id: 'parecer-manual', derivedFrom: parents, review }
}

test('A divergence that is only an ancestor of another decision still needs a review', async (t) => {
  const lab = await setup(t)
  const x = lab.observe('obs-x', 0)
  const y = lab.observe('obs-y', 1, { line: 2, derivedFrom: ['obs-x'] })
  const before = lab.publish(...RULES, x, y)
  const context = lab.publish(complete(draftOf(before, 'obs-y')))

  assert.deepEqual(actions(context), [
    ['RES-01-A', 'repeat-review'],
    ['RES-01-B', 'protect-regression'],
  ])
  const [draft, ...rest] = drafts(context)
  assert.deepEqual(rest, [])
  assert.deepEqual(draft?.item.derivedFrom, ['obs-x', 'rule-1'])
  assert.equal(JSON.stringify(draft).includes('sentinel'), false)
})

test('Relinking the rule asks for a new review that can be published with the old', async (t) => {
  const lab = await setup(t)
  const old = complete(draftOf(lab.publish(...RULES, lab.observe('obs-1', 0)), 'obs-1'))
  lab.publish(old)
  assert.deepEqual(actions(lab.load()), [['RES-01-A', 'protect-regression']])
  assert.deepEqual(drafts(lab.load()), [])

  const relinked = lab.load('rule-2')
  assert.deepEqual(actions(relinked), [['RES-01-A', 'repeat-review']])
  const draft = draftOf(relinked, 'rule-2')
  assert.deepEqual(draft.item.derivedFrom, ['obs-1', 'rule-2'])
  assert.notEqual(draft.item.id, old.id)
  assert.match(draft.item.id, /^parecer-[a-f0-9]{16}-[a-f0-9]{8}-[a-f0-9]{12}$/u)

  lab.publish(old, complete(draft))
  const after = lab.load('rule-2')
  const [suggestion, ...rest] = suggestRegressions(after, previousRecords(after))
  assert.deepEqual(rest, [])
  assert.equal(suggestion?.action, 'protect-regression')
  assert.equal(suggestion?.source.id, draft.item.id)
  assert.deepEqual(drafts(after), [])
})

test('A decision without the rule among its direct parents grounds nothing', async (t) => {
  for (const cited of [['obs-1'], ['obs-1', 'rule-1']]) {
    const lab = await setup(t)
    const parents = cited.length > 1 ? { derivedFrom: ['rule-1'] } : {}
    const before = lab.publish(...RULES, lab.observe('obs-1', 0, parents))
    const context = lab.publish(narrowed(draftOf(before, 'obs-1'), ['obs-1'], cited))

    assert.deepEqual(actions(context), [['RES-01-A', 'repeat-review']])
    assert.deepEqual(draftOf(context, 'obs-1').item.derivedFrom, ['obs-1', 'rule-1'])
  }
})

test('A citation with another digest or an incomplete decision grounds nothing', async (t) => {
  const lab = await setup(t)
  const before = lab.publish(...RULES, lab.observe('obs-1', 0))
  const context = lab.publish(complete(draftOf(before, 'obs-1')))
  const changed = (change: (record: KnowledgeRecord) => KnowledgeRecord) => {
    const items = context.view.items.map((entry) =>
      entry.kind === 'decision' ? change(entry) : entry,
    )
    return { ...context, view: { ...context.view, items } }
  }
  const altered = (target: string) =>
    changed((entry) => {
      assert.ok(entry.review)
      const references = entry.review.references.map((cited) =>
        cited.id === target ? { ...cited, digest: '0'.repeat(64) } : cited,
      )
      return { ...entry, review: { ...entry.review, references } }
    })
  const without = (field: 'review' | 'derivedFrom') =>
    changed((entry) => {
      const copy = { ...entry }
      delete copy[field]
      return copy
    })

  const cases = [altered('obs-1'), altered('rule-1'), without('review'), without('derivedFrom')]
  for (const broken of cases) {
    assert.deepEqual(actions(broken), [['RES-01-A', 'repeat-review']])
    assert.equal(drafts(broken).length, 1)
  }
})

test('Opposite grounded verdicts are kept and hide the older repetition', async (t) => {
  const lab = await setup(t)
  const records = [lab.observe('obs-1', 0), lab.observe('obs-2', 0, { line: 2 })]
  const draft = draftOf(lab.publish(...RULES, ...records), 'obs-1')
  const context = lab.publish(
    complete(draft),
    { ...complete(draft, 'refuted'), id: 'parecer-refuted', line: 2 },
    { ...narrowed(draft, ['obs-1'], ['obs-1']), line: 3 },
  )

  assert.deepEqual(actions(context).sort(), [
    ['RES-01-A', 'protect-regression'],
    ['RES-01-A', 'review-expectation'],
  ])
  // The other record of the same proposition was examined with the first one.
  assert.deepEqual(drafts(context), [])
})
