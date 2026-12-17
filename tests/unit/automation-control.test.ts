import assert from 'node:assert/strict'
import { test } from 'node:test'

import { planAutomation } from '../../src/modules/automation/decision/index.js'
import type {
  Batch,
  Observation,
  ObservedValue,
  Trace,
} from '../../src/modules/automation/diagnostics/types.js'
import { checkControl, scenarioIdentity } from '../../src/modules/automation/project/control.js'
import {
  type ApiScript,
  parseScript,
  type Profile,
  type WebScript,
} from '../../src/modules/automation/project/input.js'

const project = 'demo-project'
const delivery = 'qa1-' + 'a'.repeat(64)
const anotherDelivery = 'qa1-' + 'f'.repeat(64)
const presentation = {
  domain: 'orders',
  behavior: 'collect-quote',
  title: 'Collect quote',
  suite: 'Orders',
  scope: 'Receiving a quote',
  limit: 'Payment belongs to another case',
}

function approve(layer: 'backend' | 'frontend', subject: string, expected: string | number) {
  const approval = planAutomation({
    id: 'QUOTE-01',
    product: 'demo-store',
    layer,
    subject,
    criterion: 'QUOTE-RULE',
    revision: 'v1',
    value: 'recurring',
    authorization: 'lab',
    feasibility: 'repeatable',
    sources: [
      {
        kind: 'contract',
        ref: 'docs/orders.md#delivery',
        revision: 'v1',
        status: 'approved',
        reviewer: 'qa-reviewer',
        expected,
      },
    ],
  })
  assert.ok(approval.decision === 'automate')
  return approval
}

const apiApproval = approve('backend', 'shipping.cost', 5)
const webApproval = approve('frontend', 'shipping-quote', '5.00')

function parsedApi(overrides: Partial<Omit<ApiScript, 'layer'>> = {}): ApiScript {
  const script = parseScript(
    {
      ...presentation,
      setup: [
        { method: 'POST', path: '/cart/items', status: 201, data: { count: 1, sku: 'shirt' } },
        { method: 'PATCH', path: '/cart/address', status: 200, data: { region: 'SP' } },
      ],
      request: { method: 'GET', path: '/cart/quote', status: 200 },
      ...overrides,
    },
    'api',
  )
  assert.ok(script.layer === 'backend')
  return script
}

function parsedWeb(overrides: Partial<Omit<WebScript, 'layer'>> = {}): WebScript {
  const script = parseScript(
    {
      ...presentation,
      actions: [
        { action: 'visit', path: '/cart' },
        { action: 'fill', testId: 'region', value: 'SP' },
        { action: 'click', testId: 'quote' },
      ],
      ...overrides,
    },
    'playwright',
  )
  assert.ok(script.layer === 'frontend')
  return script
}

const apiScript = parsedApi()
const webScript = parsedWeb()

function makeBatch(
  approval = apiApproval,
  script: ApiScript | WebScript = apiScript,
  profile: Profile = 'api',
  value: ObservedValue = approval.expected,
): Batch {
  const scope = {
    organization: 'example',
    product: approval.product,
    environment: 'isolated-lab',
    project,
    profile,
    testRevision: scenarioIdentity(approval, script, profile, project),
  }
  const attempt = { run: 'capture-01', caseId: approval.id, repeat: 0, retry: 0 }
  const subject: Observation['subject'] =
    approval.layer === 'backend'
      ? { stage: 'api', target: 'response', field: approval.subject }
      : { stage: 'ui', target: approval.subject, field: 'text' }
  const observation: Observation = { kind: 'observation', sequence: 1, subject, value }
  const trace: Trace = {
    scope,
    delivery,
    attempt,
    events: [observation],
    terminal: { kind: 'passed' },
  }
  return { scope, delivery, expected: [attempt], traces: [trace] }
}

function checkApi(input: unknown) {
  return checkControl(
    apiApproval,
    apiScript,
    { profile: 'api', projectName: project, controlToken: delivery },
    input,
  )
}

function onlyTrace(batch: Batch) {
  const [trace] = batch.traces
  assert.ok(trace)
  return trace
}

test('scenario identity excludes presentation and the approved value, and canonicalizes JSON data', () => {
  const original = scenarioIdentity(apiApproval, apiScript, 'api', project)
  const reordered = parsedApi({
    title: 'Reworded title',
    domain: 'payment',
    behavior: 'quote',
    scope: 'Another phrasing',
    suite: 'Quotes',
    limit: 'Out of scope',
    setup: [
      { status: 201, method: 'POST', path: '/cart/items', data: { sku: 'shirt', count: 1 } },
      { method: 'PATCH', path: '/cart/address', status: 200, data: { region: 'SP' } },
    ],
  })
  assert.match(original, /^scenario1-[0-9a-f]{64}$/)
  assert.equal(
    scenarioIdentity({ ...apiApproval, expected: 15 }, reordered, 'api', project),
    original,
  )
})

test('scenario identity binds each case dimension and the intended project', () => {
  const original = scenarioIdentity(apiApproval, apiScript, 'api', project)
  for (const change of [
    { id: 'QUOTE-02' },
    { product: 'another-store' },
    { layer: 'frontend' as const },
    { subject: 'shipping.total' },
    { criterion: 'TAX-RULE' },
    { revision: 'v2' },
    { source: 'docs/other#tax' },
  ]) {
    assert.notEqual(
      scenarioIdentity({ ...apiApproval, ...change }, apiScript, 'api', project),
      original,
    )
  }
  assert.notEqual(scenarioIdentity(apiApproval, apiScript, 'api', 'another-project'), original)
  assert.notEqual(
    scenarioIdentity(webApproval, webScript, 'playwright', project),
    scenarioIdentity(webApproval, webScript, 'cypress', project),
  )
})

test('scenario identity binds API payload, request method, statuses and step order', () => {
  const original = scenarioIdentity(apiApproval, apiScript, 'api', project)
  const [initial, next] = apiScript.setup
  assert.ok(initial && initial.method !== 'GET' && next)
  for (const change of [
    { setup: [next, initial] },
    { setup: [{ ...initial, status: 200 }, next] },
    { setup: [{ ...initial, data: { count: 2, sku: 'shirt' } }, next] },
    { request: { ...apiScript.request, status: 202 } },
    { request: { ...apiScript.request, method: 'POST' as const, data: null } },
  ]) {
    assert.notEqual(scenarioIdentity(apiApproval, parsedApi(change), 'api', project), original)
  }
})

test('scenario identity binds browser action values and their order', () => {
  const [visit, fill, click] = webScript.actions
  assert.ok(visit?.action === 'visit' && fill?.action === 'fill' && click)
  const original = scenarioIdentity(webApproval, webScript, 'playwright', project)
  for (const actions of [
    [visit, click, fill],
    [visit, { ...fill, value: 'RJ' }, click],
  ]) {
    assert.notEqual(
      scenarioIdentity(webApproval, parsedWeb({ actions }), 'playwright', project),
      original,
    )
  }
})

test('API and browser controls without a final click authorize a single observation', () => {
  assert.equal(checkApi(makeBatch()).decision, 'automate')
  const [visit, fill, click] = webScript.actions
  assert.ok(visit && fill && click)
  for (const profile of ['playwright', 'cypress'] as const) {
    for (const actions of [[visit], [visit, click, fill], [visit, click, visit]]) {
      const script = parsedWeb({ actions })
      const batch = makeBatch(webApproval, script, profile)
      assert.equal(
        checkControl(
          webApproval,
          script,
          { profile, projectName: project, controlToken: delivery },
          batch,
        ).decision,
        'automate',
      )
    }
  }
})

test('a final browser click needs a change between ordered observations of the same result', () => {
  const after: Observation = {
    kind: 'observation',
    sequence: 2,
    subject: { stage: 'ui', target: webApproval.subject, field: 'text' },
    value: '5.00',
  }
  const before: Observation = {
    ...after,
    sequence: 1,
    subject: { ...after.subject, field: 'textBeforeClick' },
    value: '8.00',
  }
  const wrong = { ...after, value: '6.00' }
  const missing = { kind: 'missing' } as const
  for (const profile of ['playwright', 'cypress'] as const) {
    const batch = makeBatch(webApproval, webScript, profile)
    const assess = (...events: Observation[]) => {
      onlyTrace(batch).events = events
      return checkControl(
        webApproval,
        webScript,
        { profile, projectName: project, controlToken: delivery },
        batch,
      )
    }
    assert.deepEqual(assess(before, after), {
      decision: 'automate',
      reason: 'control-matches-rule',
    })
    assert.equal(assess({ ...before, value: null }, after).decision, 'automate')
    assert.equal(assess({ ...before, value: '' }, after).decision, 'automate')
    assert.deepEqual(assess({ ...before, value: after.value }, wrong), {
      decision: 'investigate',
      reason: 'control-contradicts-rule',
    })

    for (const events of [
      [after],
      [before],
      [{ ...before, value: after.value }, after],
      [{ ...before, value: wrong.value }, wrong],
      [{ ...before, value: missing }, after],
      [{ ...before, value: 8 }, after],
      [before, { ...after, value: null }],
      [before, { ...after, value: missing }],
      [before, { ...after, value: 5 }],
      [{ ...before, subject: { ...before.subject, target: 'another-element' } }, after],
      [
        { ...after, sequence: 1 },
        { ...before, sequence: 2 },
      ],
      [before, { ...before, sequence: 2 }, { ...after, sequence: 3 }],
      [before, after, { ...after, sequence: 3 }],
    ]) {
      assert.deepEqual(assess(...events), {
        decision: 'blocked',
        reason: 'control-click-effect-unconfirmed',
      })
    }
  }
})

test('a matching value on the wrong exact subject does not confirm the control', () => {
  const batch = makeBatch(webApproval, webScript, 'cypress')
  const trace = onlyTrace(batch)
  for (const subject of [
    { stage: 'api', target: webApproval.subject, field: 'text' },
    { stage: 'ui', target: 'another-element', field: 'text' },
    { stage: 'ui', target: webApproval.subject, field: 'innerText' },
  ]) {
    const traces = [
      { ...trace, events: [{ kind: 'observation', sequence: 1, subject, value: '5.00' }] },
    ]
    assert.equal(
      checkControl(
        webApproval,
        webScript,
        { profile: 'cypress', projectName: project, controlToken: delivery },
        { ...batch, traces },
      ).decision,
      'blocked',
    )
  }
})

test('a control departure is sent to investigation despite a passing capture and no assertion', () => {
  for (const value of [6, '5', null, { kind: 'missing' } as const]) {
    assert.equal(checkApi(makeBatch(apiApproval, apiScript, 'api', value)).decision, 'investigate')
  }
  const batch = makeBatch()
  assert.equal(
    checkControl(
      { ...apiApproval, expected: 7 },
      apiScript,
      { profile: 'api', projectName: project, controlToken: delivery },
      batch,
    ).decision,
    'investigate',
  )
})

test('a central failed comparison supports investigation while an incidental or derived failure blocks', () => {
  const batch = makeBatch(apiApproval, apiScript, 'api', 6)
  const trace = onlyTrace(batch)
  const actual = trace.events[0]
  assert.ok(actual?.kind === 'observation')
  const other: Observation = {
    ...actual,
    sequence: 2,
    subject: { ...actual.subject, field: 'status' },
    value: 503,
  }
  const failure: Trace['terminal'] = { kind: 'failed', sequence: 3 }
  const compare: Trace['events'][number] = {
    kind: 'comparison',
    sequence: 3,
    actual: 1,
    expected: { kind: 'literal', value: 5 },
  }
  function comparisonResult(comparison: typeof compare) {
    return checkApi({
      ...batch,
      traces: [{ ...trace, terminal: failure, events: [actual, other, comparison] }],
    }).decision
  }
  assert.equal(comparisonResult(compare), 'investigate')
  assert.equal(comparisonResult({ ...compare, actual: 2 }), 'blocked')
  assert.equal(
    comparisonResult({ ...compare, expected: { kind: 'observed', sequence: 2 } }),
    'blocked',
  )
  assert.equal(comparisonResult({ ...compare, expected: { kind: 'literal', value: 7 } }), 'blocked')
})

test('a passed self-comparison does not hide the recorded departure from the rule', () => {
  const batch = makeBatch(apiApproval, apiScript, 'api', 6)
  const trace = onlyTrace(batch)
  const traces = [
    {
      ...trace,
      events: [
        ...trace.events,
        { kind: 'comparison', sequence: 2, actual: 1, expected: { kind: 'observed', sequence: 1 } },
      ],
    },
  ]
  assert.equal(checkApi({ ...batch, traces }).decision, 'investigate')
})

test('the scenario, delivery and declared attempt must identify this exact capture', () => {
  const batch = makeBatch()
  const trace = onlyTrace(batch)
  for (const other of [
    { product: 'foreign-product' },
    { project: 'foreign-project' },
    { profile: 'playwright' },
    { testRevision: scenarioIdentity(apiApproval, parsedApi({ setup: [] }), 'api', project) },
  ]) {
    const scope = { ...batch.scope, ...other }
    assert.equal(checkApi({ ...batch, scope, traces: [{ ...trace, scope }] }).decision, 'blocked')
  }
  const attempt = { ...trace.attempt, caseId: 'OTHER-01' }
  assert.equal(
    checkApi({ ...batch, expected: [attempt], traces: [{ ...trace, attempt }] }).decision,
    'blocked',
  )
  assert.equal(
    checkApi({
      ...batch,
      delivery: anotherDelivery,
      traces: [{ ...trace, delivery: anotherDelivery }],
    }).decision,
    'blocked',
  )
  assert.equal(
    checkControl(
      apiApproval,
      apiScript,
      { profile: 'api', projectName: project, controlToken: 'marketing-label' },
      batch,
    ).decision,
    'blocked',
  )
})

test('different, undeclared, missing, historical and duplicate attempts block the control', () => {
  const batch = makeBatch()
  const trace = onlyTrace(batch)
  const attempt = { ...trace.attempt, retry: 1 }
  for (const candidate of [
    { ...batch, traces: [] },
    { ...batch, expected: [] },
    { ...batch, expected: [trace.attempt, trace.attempt] },
    { ...batch, expected: [attempt], traces: [{ ...trace, attempt }] },
    { ...batch, traces: [trace, trace] },
    { ...batch, traces: [trace, { ...trace, delivery: anotherDelivery }] },
    { ...batch, traces: [trace, { ...trace, attempt: { ...trace.attempt, repeat: 1 } }] },
    { ...batch, traces: [{ ...trace, attempt: { ...trace.attempt, run: 'unplanned-run' } }] },
  ]) {
    assert.equal(checkApi(candidate).decision, 'blocked')
  }
})

test('ambiguous, absent and interrupted captures do not authorize generation', () => {
  const batch = makeBatch()
  const trace = onlyTrace(batch)
  const [actual] = trace.events
  assert.ok(actual)
  for (const sample of [
    { ...trace, events: [] },
    { ...trace, events: [actual, { ...actual, sequence: 2 }] },
    { ...trace, terminal: { kind: 'interrupted', code: 'network' } },
    { ...trace, terminal: { kind: 'skipped', code: 'unsupported' }, events: [] },
    { ...trace, terminal: { kind: 'failed', sequence: 2 } },
  ]) {
    assert.equal(checkApi({ ...batch, traces: [sample] }).decision, 'blocked')
  }
  assert.equal(checkApi(null).decision, 'blocked')
  assert.equal(checkApi({ ...batch, traces: [{}] }).decision, 'blocked')
})

test('all planned repetitions require valid observations and any departure triggers investigation', () => {
  const batch = makeBatch()
  const trace = onlyTrace(batch)
  const [actual] = trace.events
  assert.ok(actual?.kind === 'observation')
  const attempt = { ...trace.attempt, repeat: 1 }
  const expected = [...batch.expected, attempt]
  const repeat = { ...trace, attempt }
  const divergent = { ...repeat, events: [{ ...actual, value: 7 }] }
  assert.equal(checkApi({ ...batch, expected, traces: [trace, repeat] }).decision, 'automate')
  assert.equal(checkApi({ ...batch, expected, traces: [trace, divergent] }).decision, 'investigate')
  assert.equal(
    checkApi({ ...batch, expected, traces: [trace, { ...repeat, events: [] }] }).decision,
    'blocked',
  )
})

test('control observations cannot cross clarifications of the same approved effect', () => {
  const script = parsedApi()
  const token = (letter: string) => 'reply1-' + letter.repeat(64)
  const first = { ...apiApproval, resolutionToken: token('1') }
  const second = { ...apiApproval, resolutionToken: token('2') }
  const identity = (approval: typeof apiApproval) =>
    scenarioIdentity(approval, script, 'api', project)
  // Captures from suites predating the follow-up field must still be readable.
  assert.equal(
    identity(apiApproval),
    'scenario1-26f1829cdc5e31781e99c7230370be8489264aa316a76de6122b1f0585ef29fb',
  )
  assert.notEqual(identity(first), identity(apiApproval))
  assert.notEqual(identity(first), identity(second))
  assert.equal(
    checkControl(
      first,
      script,
      { profile: 'api', projectName: project, controlToken: delivery },
      makeBatch(),
    ).reason,
    'control-scenario-mismatch',
  )
})

const persisted = { ...apiApproval, readback: { resource: '/cart/quote', initial: 9 } }
const updateQuote = parsedApi({
  setup: [{ method: 'PATCH', path: '/cart/quote', status: 204, data: { cost: 5 } }],
})
const measuredProject = { profile: 'api', projectName: project, controlToken: delivery } as const

test('persistence binds the initial state and refuses a plain API capture', () => {
  const identity = (approval: typeof apiApproval) =>
    scenarioIdentity(approval, updateQuote, 'api', project)
  assert.notEqual(identity(persisted), identity(apiApproval))
  const changed = { ...persisted, readback: { ...persisted.readback, initial: 8 } }
  assert.notEqual(identity(persisted), identity(changed))
  const batch = makeBatch(persisted, updateQuote)
  assert.equal(checkControl(persisted, updateQuote, measuredProject, batch).decision, 'blocked')
})

test('a readback control requires both values in order on the same attempt', () => {
  const before: Observation = {
    kind: 'observation',
    sequence: 1,
    value: 9,
    subject: { stage: 'api', target: persisted.readback.resource, field: 'shipping.cost' },
  }
  const after: Observation = {
    kind: 'observation',
    sequence: 2,
    value: 5,
    subject: { stage: 'persistence', target: '/cart/quote', field: 'shipping.cost' },
  }
  const assess = (...events: Observation[]) => {
    const batch = makeBatch(persisted, updateQuote)
    onlyTrace(batch).events = events
    return checkControl(persisted, updateQuote, measuredProject, batch).decision
  }
  assert.equal(assess(before, after), 'automate')
  assert.equal(assess(before, { ...after, value: 6 }), 'investigate')
  assert.equal(assess(after), 'blocked')
  const other = { ...before, subject: { ...before.subject, target: '/cart/other' } }
  assert.equal(assess(other, after), 'blocked')
  assert.equal(assess({ ...before, value: 5 }, after), 'blocked')
  assert.equal(assess({ ...after, sequence: 1 }, { ...before, sequence: 2 }), 'blocked')
  assert.equal(assess(before, { ...before, sequence: 2 }, { ...after, sequence: 3 }), 'blocked')
  assert.equal(
    assess(before, { ...after, subject: { ...after.subject, target: '/cart/tax' } }),
    'blocked',
  )
})

test('an API control must observe the exact entity before the business field in the same trace', () => {
  const entity = { field: 'shipping.order', value: 17 }
  const approval = { ...apiApproval, entity }
  const input = makeBatch(approval)
  const config = { profile: 'api' as const, projectName: project, controlToken: delivery }
  const check = () => checkControl(approval, apiScript, config, input)
  assert.equal(check().reason, 'control-entity-unconfirmed')
  const event = (field: string, value: ObservedValue, sequence: number): Observation => ({
    kind: 'observation',
    subject: { stage: 'api', target: 'response', field },
    value,
    sequence,
  })
  const trace = onlyTrace(input)
  const effect = event(approval.subject, 5, 2)
  for (const wrong of [18, '17', null, { kind: 'missing' } as const]) {
    trace.events = [event(entity.field, wrong, 1), effect]
    assert.equal(check().reason, 'control-entity-unconfirmed')
  }
  trace.events = [{ ...effect, sequence: 1 }, event(entity.field, 17, 2)]
  assert.equal(check().reason, 'control-entity-unconfirmed')
  trace.events = [event(entity.field, 17, 1), effect, event(entity.field, 17, 3)]
  assert.equal(check().reason, 'control-entity-unconfirmed')
  trace.events = [event(entity.field, 17, 1), effect]
  assert.equal(check().decision, 'automate')
  assert.equal(checkApi(input).reason, 'control-scenario-mismatch')
  assert.equal(
    checkControl({ ...approval, entity: { ...entity, value: '17' } }, apiScript, config, input)
      .reason,
    'control-scenario-mismatch',
  )
  trace.events = [event(entity.field, 17, 1), { ...effect, value: 6 }]
  assert.equal(check().decision, 'investigate')
})

test('an initial and final read must both identify the same entity before comparing stored state', () => {
  const resource = '/orders/quote'
  const approval = {
    ...apiApproval,
    entity: { field: 'code', value: 'SP' },
    readback: { resource, initial: 0 },
  }
  const script = parsedApi({
    request: { method: 'GET', path: resource, status: 200 },
    setup: [{ method: 'PATCH', path: resource, status: 200, data: { region: 'SP' } }],
  })
  const input = makeBatch(approval, script)
  const check = () =>
    checkControl(
      approval,
      script,
      { profile: 'api', projectName: project, controlToken: delivery },
      input,
    )
  const events = (initial: string, final: string): Observation[] => [
    {
      kind: 'observation',
      subject: { stage: 'api', target: resource, field: 'code' },
      value: initial,
      sequence: 1,
    },
    {
      kind: 'observation',
      subject: { stage: 'api', target: resource, field: approval.subject },
      value: 0,
      sequence: 2,
    },
    {
      kind: 'observation',
      subject: { stage: 'persistence', target: resource, field: 'code' },
      value: final,
      sequence: 3,
    },
    {
      kind: 'observation',
      subject: { stage: 'persistence', target: resource, field: approval.subject },
      value: 5,
      sequence: 4,
    },
  ]
  const trace = onlyTrace(input)
  trace.events = events('RJ', 'SP')
  assert.equal(check().reason, 'control-entity-unconfirmed')
  trace.events = events('SP', 'RJ')
  assert.equal(check().reason, 'control-entity-unconfirmed')
  trace.events = events('SP', 'SP')
  assert.equal(check().decision, 'automate')
  trace.events.splice(0, 1)
  assert.equal(check().reason, 'control-entity-unconfirmed')
})
