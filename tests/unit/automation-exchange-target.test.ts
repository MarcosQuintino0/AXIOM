import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test, { type TestContext } from 'node:test'

import {
  catalog,
  createExchangeExample,
  scope,
} from '../../examples/automation-exchange/example.js'
import { refutationsOf } from '../../src/context/knowledge/authority.js'
import {
  ingestKnowledge,
  type KnowledgeDecision,
  type KnowledgeRecord,
  type KnowledgeView,
  readKnowledge,
} from '../../src/context/knowledge/index.js'
import { applyPreview, preview } from '../../src/context/knowledge/onboarding.js'
import { previewPlan } from '../../src/context/knowledge/plans.js'
import { digest } from '../../src/core/shared/hash.js'
import {
  assessCriteria,
  assessCriterion,
} from '../../src/modules/automation/maintenance/exchange/criteria.js'
import { exchangeCommand } from '../../src/modules/automation/maintenance/exchange/index.js'
import type {
  DecisionDraft,
  ExchangeContext,
  ExchangeReport,
} from '../../src/modules/automation/maintenance/exchange/model.js'
import { suggestRegressions } from '../../src/modules/automation/maintenance/exchange/regressions.js'
import { loadExchange } from '../../src/modules/automation/maintenance/exchange/request.js'
import { previousRecords } from '../../src/modules/automation/maintenance/exchange/tag.js'
import { taskContext } from '../../src/modules/knowledge/task.js'
import { knowledgeAuthority } from '../../src/modules/product-map/evidence/knowledge.js'
import { present } from '../support/fixtures.js'

const CATALOG = 'catalog.json'
const REQUEST = 'qa/intercambio.json'
const APPROVAL = 'norma-aprovada'
const verdicts = ['confirmed', 'refuted'] as const
type Verdict = (typeof verdicts)[number]
/** The example requirement already names the regression that it protects. */
const ACTIONS = { confirmed: 'keep-protection', refuted: 'review-expectation' } as const

function find(view: KnowledgeView, id: string): KnowledgeRecord {
  return present(view.items.find((item) => item.id === id))
}

/** Fill the fields of the reviewer. A null target reproduces a review made before targets. */
function complete(
  { item }: DecisionDraft,
  verdict: Verdict,
  target: string | null = item.review.target,
): KnowledgeDecision {
  const { target: _drafted, ...review } = item.review
  return {
    ...item,
    source: 'pareceres',
    origin: 'parecer.md',
    line: 1,
    validFrom: scope.asOf,
    validTo: '2027-01-14',
    review: {
      ...review,
      reviewedOn: scope.asOf,
      author: 'qa-reservas',
      reviewer: 'revisor-independente',
      verdict,
      reason: 'Private synthetic rationale',
      ...(target !== null && { target }),
    },
  }
}

/** Apply the contract and the divergence through the public flow, up to the printed draft. */
async function diverged(t: TestContext) {
  const parent = mkdtempSync(join(tmpdir(), 'qa-exchange-target-'))
  t.after(() => rmSync(parent, { recursive: true, force: true }))
  const root = createExchangeExample(join(parent, 'qa'))
  const save = (path: string, content: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
  const grant = structuredClone(scope)
  const sync = () => {
    const { token, issues } = preview(root, grant, CATALOG)
    assert.ok(token, JSON.stringify(issues))
    applyPreview(root, grant, CATALOG, token)
  }
  sync()
  const { material } = await exchangeCommand(root, REQUEST)
  for (const { path, content } of material.files) save(path, content)
  grant.sources.push(...material.missingGrants)
  const [product] = structuredClone(catalog.products)
  assert.ok(product)
  const sources = [...product.sources, ...material.catalogSources]
  save(CATALOG, JSON.stringify({ products: [{ ...product, sources }] }))
  save('scope.json', JSON.stringify(grant))
  sync()

  const exchange = () => exchangeCommand(root, REQUEST)
  const draft = async () => {
    const { decisions } = await exchange()
    assert.equal(decisions.length, 1)
    return present(decisions[0])
  }
  const read = () => readKnowledge(root, grant)
  const publish = (...items: KnowledgeDecision[]) => ingestKnowledge(root, grant, { items })
  const { item } = await draft()
  const divergence = item.review.target
  const rule = present(item.derivedFrom.find((id) => id !== divergence))
  return { root, grant, exchange, draft, read, publish, divergence, rule }
}

type Lab = Awaited<ReturnType<typeof diverged>>

/** Publish a normative approval of the rule alone, and return it to be sent again unchanged. */
async function approve({ draft, publish, rule }: Lab) {
  const base = complete(await draft(), 'confirmed', rule)
  const references = base.review.references.filter(({ id }) => id === rule)
  const approval: KnowledgeDecision = {
    ...base,
    id: APPROVAL,
    line: 2,
    derivedFrom: [rule],
    review: { ...base.review, references },
  }
  publish(approval)
  return approval
}

interface ReviewOptions {
  parents: string[]
  /** Null reproduces a review made before targets. */
  target: string | null
  verdict?: Verdict
  line?: number
}

/** Review any published records at the current revision, citing their whole closure. */
function review(
  lab: Lab,
  id: string,
  { parents, target, verdict = 'refuted', line = 1 }: ReviewOptions,
): KnowledgeDecision {
  const view = lab.read()
  const { organization, product, version, revision } = view
  const cited = new Set(parents)
  for (const parent of cited)
    for (const ancestor of find(view, parent).derivedFrom ?? []) cited.add(ancestor)
  return {
    ...{ id, source: 'pareceres', origin: 'parecer.md', line, version },
    kind: 'decision',
    text: 'Synthetic opinion ' + id,
    validFrom: scope.asOf,
    validTo: '2027-01-14',
    derivedFrom: parents,
    review: {
      ...{ organization, product, revision, reviewedOn: scope.asOf, verdict },
      author: 'qa-reservas',
      reviewer: 'revisor-independente',
      reason: 'Private synthetic rationale',
      references: [...cited].map((key) => ({ id: key, digest: find(view, key).digest })),
      ...(target !== null && { target }),
    },
  }
}

function answers({ regressions }: Pick<ExchangeReport, 'regressions'>) {
  return regressions.map(({ action, source }) => [action, source.id])
}

function answersOf(context: ExchangeContext) {
  return answers({ regressions: suggestRegressions(context, previousRecords(context)) })
}

function stateOf({ criteria }: ExchangeReport) {
  return criteria.find(({ rule }) => rule === 'RES-01')?.state
}

/** Load the exchange as if the source of this one decision were unavailable. */
async function withStale({ root }: Lab, id: string): Promise<ExchangeContext> {
  const context = await loadExchange(root, REQUEST)
  const items = context.view.items.map((item) => (item.id === id ? { ...item, stale: true } : item))
  const view = { ...context.view, items }
  const criteria = assessCriteria(context.maintenance, context.request.links, view)
  return { ...context, view, criteria }
}

function authority({ rule }: Lab, view: KnowledgeView, decision = APPROVAL) {
  const { organization, product, version } = view
  const delivery = { organization, product, version, environment: 'lab', profile: 'api' }
  const { digest: hash, text } = find(view, rule)
  const reference = { item: rule, decision, digest: hash }
  return knowledgeAuthority(view, { ...delivery, components: {} }, reference, text)?.authority
}

function plan({ root, grant, rule }: Lab, view: KnowledgeView, decision = APPROVAL) {
  return previewPlan(root, grant, {
    deliveryHash: digest('delivery'),
    session: 'sessions/producer',
    missionHash: digest('mission'),
    criterion: 'CR-1',
    revision: 'r1',
    item: rule,
    decision,
    ruleDigest: find(view, rule).digest,
    decisionDigest: find(view, decision).digest,
    knowledgeRevision: view.revision,
    actor: 'operator',
    risk: 'R1',
    riskDigest: digest('risk'),
  })
}

test('a draft targets the divergence, keeps every parent and is never persisted', async (t) => {
  const lab = await diverged(t)
  const before = lab.read()
  const { item } = await lab.draft()
  assert.equal(find(before, item.review.target).kind, 'evidence')
  assert.equal(find(before, lab.rule).kind, 'rule')
  assert.deepEqual(item.derivedFrom.toSorted(), [lab.divergence, lab.rule].toSorted())
  assert.deepEqual(
    item.review.references,
    [lab.divergence, lab.rule].toSorted().map((id) => ({ id, digest: find(before, id).digest })),
  )
  assert.equal(item.review.revision, before.revision)
  assert.deepEqual([item.review.verdict, item.review.reviewer, item.source], [null, null, null])

  // The ID that the same citation graph had before targets stays free for the older review.
  const graph = digest(JSON.stringify([item.derivedFrom, item.review.references])).slice(0, 12)
  assert.match(item.id, /^parecer-[a-f0-9]{16}-[a-f0-9]{8}-[a-f0-9]{12}$/u)
  assert.equal(item.id.endsWith(graph), false)

  const incomplete = JSON.parse(JSON.stringify({ items: [item] }))
  assert.throws(() => ingestKnowledge(lab.root, lab.grant, incomplete))
  assert.deepEqual(lab.read(), before)
})

test('either verdict about the divergence leaves the approved rule usable everywhere', async (t) => {
  for (const verdict of verdicts) {
    const lab = await diverged(t)
    const approval = await approve(lab)
    const draft = await lab.draft()
    const { id } = draft.item
    const view = lab.publish(approval, complete(draft, verdict))

    assert.equal(authority(lab, view), 'approved')
    assert.ok(plan(lab, view))
    assert.equal(authority(lab, view, id), 'candidate')
    assert.throws(() => plan(lab, view, id), /does not confirm/)

    const refuted = verdict === 'refuted' ? [id] : []
    const lookup = refutationsOf(view)
    assert.deepEqual(lookup(find(view, lab.rule)), { direct: [], indirect: refuted })
    assert.deepEqual(lookup(find(view, lab.divergence)), { direct: refuted, indirect: [] })
    const query = { text: 'cancelar reserva paga', limit: 20, maxChars: 40000 }
    const { hits, alerts = [] } = taskContext(view, 'plan', query)
    assert.ok(hits.some((hit) => hit.id === lab.rule))
    assert.deepEqual(
      alerts.filter((alert) => alert.rule === lab.rule).map(({ kind }) => kind),
      refuted.map(() => 'indirect-refutation'),
    )

    const answered = await lab.exchange()
    assert.deepEqual(answered.decisions, [])
    assert.deepEqual(
      answered.regressions.map(({ action, source }) => [action, source.id]),
      [[verdict === 'refuted' ? 'review-expectation' : 'keep-protection', id]],
    )
  }
})

test('a review made before targets judges all parents in both the map and automation', async (t) => {
  for (const verdict of verdicts) {
    const lab = await diverged(t)
    const approval = await approve(lab)
    const legacy = { ...complete(await lab.draft(), verdict, null), id: 'parecer-anterior' }
    const view = lab.publish(approval, legacy)
    assert.equal(authority(lab, view), verdict === 'refuted' ? 'conflict' : 'approved')
    assert.equal(authority(lab, view, legacy.id), verdict === 'refuted' ? 'conflict' : 'approved')
    if (verdict === 'refuted') assert.throws(() => plan(lab, view), /disputed/)

    const answered = await lab.exchange()
    const refuted = verdict === 'refuted'
    assert.equal(stateOf(answered), refuted ? 'conflict' : 'linked')
    assert.deepEqual(answered.decisions, [])
    assert.deepEqual(answers(answered), [[refuted ? 'repeat-review' : ACTIONS[verdict], legacy.id]])
  }
})

test('a review of the rule that cites the divergence does not answer the exchange', async (t) => {
  const lab = await diverged(t)
  const approval = await approve(lab)
  const norm = { ...complete(await lab.draft(), 'confirmed', lab.rule), id: 'norma-revista' }
  assert.equal(authority(lab, lab.publish(approval, norm)), 'approved')

  const waiting = await lab.exchange()
  assert.deepEqual(answers(waiting), [['repeat-review', norm.id]])
  const draft = present(waiting.decisions[0])
  assert.equal(draft.item.review.target, lab.divergence)

  lab.publish(approval, norm, { ...complete(draft, 'confirmed'), line: 3 })
  const answered = await lab.exchange()
  assert.deepEqual(answered.decisions, [])
  assert.deepEqual(answers(answered), [['keep-protection', draft.item.id]])
})

test('a refuted rule withholds the draft, even when the review cites the divergence', async (t) => {
  for (const citing of [true, false]) {
    const lab = await diverged(t)
    const approval = await approve(lab)
    const parents = citing ? [lab.divergence, lab.rule] : [lab.rule]
    const norm = review(lab, 'norma-refutada', { parents, target: lab.rule, line: 3 })
    const view = lab.publish(approval, norm)
    assert.equal(authority(lab, view), 'conflict')
    assert.throws(() => plan(lab, view), /disputed/)

    const report = await lab.exchange()
    assert.equal(stateOf(report), 'conflict')
    assert.deepEqual(report.decisions, [])
    assert.deepEqual(answers(report), citing ? [['repeat-review', norm.id]] : [])
    assert.ok(report.pending.some(({ reason }) => reason === 'criterion-conflict'))
  }
})

test('refuting the rule turns either verdict into a new review and keeps the evidence', async (t) => {
  for (const verdict of verdicts) {
    const lab = await diverged(t)
    const opinion = complete(await lab.draft(), verdict)
    lab.publish(opinion)
    const before = await lab.exchange()
    assert.equal(stateOf(before), 'linked')
    assert.deepEqual(answers(before), [[ACTIONS[verdict], opinion.id]])

    const target = lab.rule
    const norm = review(lab, 'norma-refutada', { parents: [target], target, line: 3 })
    const view = lab.publish(opinion, norm)
    const after = await lab.exchange()
    assert.equal(stateOf(after), 'conflict')
    assert.deepEqual(after.decisions, [])
    assert.deepEqual(answers(after), [['repeat-review', opinion.id]])
    for (const id of [opinion.id, lab.divergence, lab.rule])
      assert.equal(find(view, id).stale, false)

    // An outdated link must not ask the author to follow the refuted text.
    const link = { rule: 'RES-01', revision: '3', record: lab.rule, digest: '0'.repeat(64) }
    assert.equal(assessCriterion({ code: 'RES-01', revision: '3' }, link, view).state, 'conflict')
  }
})

test('a refuted decision or a refuted additional ground answers nothing', async (t) => {
  for (const verdict of verdicts) {
    for (const directly of [true, false]) {
      const lab = await diverged(t)
      const other = present(
        lab.read().items.find(({ id, kind }) => kind === 'rule' && id !== lab.rule),
      ).id
      const parents = [lab.divergence, lab.rule, other]
      const opinion = review(lab, 'parecer-amplo', { parents, target: lab.divergence, verdict })
      lab.publish(opinion)
      assert.deepEqual(answers(await lab.exchange()), [[ACTIONS[verdict], opinion.id]])

      const target = directly ? opinion.id : other
      const challenge = review(lab, 'contestacao', { parents: [target], target, line: 2 })
      lab.publish(opinion, challenge)
      const report = await lab.exchange()
      assert.equal(stateOf(report), 'linked')
      assert.equal(report.decisions.length, 1)
      // The challenge of the opinion also cites the divergence, through the opinion.
      assert.deepEqual(answers(report), [
        ...(directly ? [['repeat-review', challenge.id]] : []),
        ['repeat-review', opinion.id],
      ])

      const context = await withStale(lab, challenge.id)
      assert.equal(context.criteria.get('RES-01')?.state, 'linked')
      assert.deepEqual(answersOf(context), [['repeat-review', opinion.id]])
    }
  }
})

test('competing verdicts about the divergence stand until one of them is refuted', async (t) => {
  for (const targeted of [true, false]) {
    const lab = await diverged(t)
    const parents = [lab.divergence, lab.rule]
    const target = lab.divergence
    const kept = review(lab, 'parecer-a', { parents, target, verdict: 'confirmed' })
    const opposite = review(lab, 'parecer-b', {
      parents,
      target: targeted ? target : null,
      line: 2,
    })
    lab.publish(kept, opposite)
    const both = await lab.exchange()
    if (!targeted) {
      assert.equal(stateOf(both), 'conflict')
      assert.deepEqual(answers(both), [
        ['repeat-review', kept.id],
        ['repeat-review', opposite.id],
      ])
      const stale = await withStale(lab, opposite.id)
      assert.equal(stale.criteria.get('RES-01')?.state, 'unavailable')
      assert.deepEqual(answersOf(stale), [['repeat-review', kept.id]])
      continue
    }
    assert.equal(stateOf(both), 'linked')
    assert.deepEqual(both.decisions, [])
    assert.deepEqual(answers(both), [
      ['keep-protection', kept.id],
      ['review-expectation', opposite.id],
    ])
    assert.deepEqual(answersOf(await withStale(lab, opposite.id)), [['keep-protection', kept.id]])

    const challenge = review(lab, 'parecer-c', {
      parents: [opposite.id],
      target: opposite.id,
      line: 3,
    })
    lab.publish(kept, opposite, challenge)
    assert.deepEqual(answers(await lab.exchange()), [['keep-protection', kept.id]])
  }
})

test('a stale refutation hides the rule only when it judged the rule', async (t) => {
  for (const [parent, target, state] of [
    ['rule', 'rule', 'unavailable'],
    ['rule', null, 'unavailable'],
    ['both', 'rule', 'unavailable'],
    ['both', 'divergence', 'linked'],
    ['both', null, 'unavailable'],
  ] as const) {
    const lab = await diverged(t)
    const parents = parent === 'both' ? [lab.divergence, lab.rule] : [lab.rule]
    const refutation = review(lab, 'refutacao', { parents, target: target && lab[target] })
    lab.publish(refutation)
    const current = state === 'linked' ? 'linked' : 'conflict'
    assert.equal(stateOf(await lab.exchange()), current)
    const context = await withStale(lab, refutation.id)
    assert.equal(context.criteria.get('RES-01')?.state, state)
  }
})

test('withholding or revoking the divergence hides its verdict and spares the rule', async (t) => {
  for (const targeted of [true, false]) {
    const lab = await diverged(t)
    const approval = await approve(lab)
    const draft = await lab.draft()
    const target = targeted ? lab.divergence : null
    const current = lab.publish(approval, complete(draft, 'refuted', target))
    const { source } = find(current, lab.divergence)

    const sources = lab.grant.sources.filter((name) => name !== source)
    const narrow = readKnowledge(lab.root, { ...lab.grant, sources })
    assert.equal(
      narrow.items.some(({ id }) => id === draft.item.id),
      false,
    )
    assert.doesNotMatch(JSON.stringify(narrow), new RegExp(draft.item.id, 'u'))
    assert.equal(authority(lab, narrow), 'approved')

    const revoked = ingestKnowledge(lab.root, lab.grant, { items: [], revoked: [source] })
    assert.equal(
      revoked.items.some(({ id }) => id === draft.item.id),
      false,
    )
    // Without a target the lost refutation also opposed the rule, so its approval is retired.
    assert.equal(authority(lab, revoked), targeted ? 'approved' : 'stale')
  }
})

test('reviewing again preserves the disputed opinion and its refutation', async (t) => {
  const lab = await diverged(t)
  const opinion = complete(await lab.draft(), 'confirmed')
  lab.publish(opinion)
  const rejection = review(lab, 'retirada', { parents: [opinion.id], target: opinion.id, line: 2 })
  lab.publish(opinion, rejection)
  const next = await lab.draft()
  assert.notEqual(next.item.id, opinion.id)
  assert.equal(next.item.id, (await lab.draft()).item.id)
  const renewed = { ...complete(next, 'refuted'), line: 3 }
  const result = lab.publish(opinion, rejection, renewed)
  for (const { id } of [opinion, rejection, renewed]) assert.equal(find(result, id).stale, false)
})
