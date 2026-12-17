import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import type { Delivery, ProductInput } from '../../src/contracts/product-map.js'
import { contrastCommand } from '../../src/modules/automation/collect.js'
import type { Attempt, Trace } from '../../src/modules/automation/diagnostics/types.js'
import { automationCommand } from '../../src/modules/automation/index.js'
import { strictJson } from '../../src/modules/automation/json.js'
import { deliveryIdentity, linkCommand } from '../../src/modules/automation/link.js'
import { productMapCommand } from '../../src/modules/product-map/index.js'

const control: Delivery = {
  organization: 'qa',
  product: 'warehouse',
  environment: 'lab',
  profile: 'standard',
  version: 'working',
  components: { api: 'working-build' },
}
const mutation: Delivery = { ...control, version: 'changed', components: { api: 'changed-build' } }
const controlToken = deliveryIdentity(control).token
const mutationToken = deliveryIdentity(mutation).token
const scope = {
  organization: 'qa',
  product: 'warehouse',
  environment: 'lab',
  project: 'warehouse-api',
  profile: 'api',
  testRevision: 't1',
}
const product: ProductInput = {
  schema: 1,
  delivery: control,
  criteria: [
    {
      id: 'C1',
      revision: '1',
      layer: 'backend',
      module: 'Storage',
      area: 'Stock',
      expected: 'Eight units remain',
      source: 'rules#2',
      authority: 'approved',
      reviewer: 'owner',
      mode: 'automated',
      risk: 'high',
    },
  ],
  bindings: [
    {
      id: 'B1',
      criterion: 'C1',
      revision: '1',
      test: 'A1',
      kind: 'automated',
      status: 'reviewed',
      reviewer: 'qa',
      assertion: 'quantity = 8',
      testRevision: 't1',
    },
  ],
  observations: [],
}
const subject = { stage: 'api', target: 'response', field: 'quantity' } as const
const requirement = {
  id: 'C1',
  revision: '1',
  layer: 'backend',
  binding: 'B1',
  testRevision: 't1',
  runs: ['["control-run",0,0]'],
}

function completed(delivery: string, run: string, value: number, repeat = 0): Trace {
  return {
    delivery,
    scope,
    attempt: { run, caseId: 'A1', repeat, retry: 0 },
    events: [
      { kind: 'observation', sequence: 1, subject, value },
      { kind: 'comparison', sequence: 2, actual: 1, expected: { kind: 'literal', value: 8 } },
    ],
    terminal: value === 8 ? { kind: 'passed' } : { kind: 'failed', sequence: 2 },
  }
}

const good = completed(controlToken, 'control-run', 8)
const bad = completed(mutationToken, 'mutation-run', 5)
function interrupted(trace: Trace): Trace {
  return { ...trace, events: [], terminal: { kind: 'interrupted', code: 'offline' } }
}
const pending = interrupted(bad)

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-link-pending-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const save = (file: string, data: unknown) =>
    writeFileSync(join(root, file), JSON.stringify(data))
  save('facts.json', {
    id: 'A1',
    product: 'warehouse',
    criterion: 'C1',
    revision: '1',
    layer: 'backend',
    subject: 'quantity',
    authorization: 'lab',
    feasibility: 'repeatable',
    value: 'recurring',
    sources: [
      {
        kind: 'decision',
        ref: 'rules#2',
        revision: '1',
        status: 'approved',
        reviewer: 'owner',
        expected: 8,
      },
    ],
  })
  function batch(delivery: string, traces: Trace[], expected: Attempt[]) {
    const files = traces.map((trace, index) => {
      const name = `${delivery}-${index}.json`
      save(name, trace)
      return name
    })
    return { delivery, files, expected }
  }
  function plan(
    baseline = [good],
    contrast = [pending],
    baselineExpected = baseline.map(({ attempt }) => attempt),
    contrastExpected = contrast.map(({ attempt }) => attempt),
  ) {
    save('plan.json', {
      schema: 1,
      facts: 'facts.json',
      scope,
      baseline: batch(controlToken, baseline, baselineExpected),
      contrast: batch(mutationToken, contrast, contrastExpected),
    })
  }
  async function review(side: 'baseline' | 'contrast' = 'baseline') {
    const delivery = side === 'baseline' ? control : mutation
    const counterpart = side === 'baseline' ? mutation : control
    const { evidenceHash } = await contrastCommand(root, ['plan.json'])
    save('map.json', { ...product, delivery })
    const approved = {
      rule: 'Eight units remain',
      assertion: 'quantity = 8',
      subject: 'quantity',
      expected: 8,
    }
    const link = {
      plan: 'plan.json',
      project: scope.project,
      binding: 'B1',
      side,
      reviewer: 'qa',
      evidenceHash,
      counterpart,
      approved,
    }
    save('review.json', { schema: 1, delivery, links: [link] })
    return { delivery, link }
  }
  function link() {
    return linkCommand(root, ['--record-inconclusive', 'map.json', 'review.json'])
  }
  return { root, plan, review, link, save }
}

test('a reviewed interruption is visible on both deliveries with no new coverage or verification', async (t) => {
  const { root, plan, review, save } = fixture(t)
  plan()
  for (const [side, run] of [
    ['baseline', '["control-run",0,0]'],
    ['contrast', '["mutation-run",0,0]'],
  ] as const) {
    const { delivery } = await review(side)
    await assert.rejects(
      automationCommand(root, ['link', 'map.json', 'review.json']),
      /demonstrated contrast/,
    )
    const imported = await automationCommand(root, [
      'link',
      '--record-inconclusive',
      'map.json',
      'review.json',
    ])
    const attempt = {
      testRevision: 't1',
      delivery,
      run,
      checked: false,
      outcome: 'inconclusive',
    }
    assert.deepEqual(imported, {
      ...product,
      delivery,
      observations: [{ binding: 'B1', ...attempt }],
    })
    save('linked.json', imported)
    const before = await productMapCommand(root, ['render', 'map.json'])
    const after = await productMapCommand(root, ['render', 'linked.json'])
    assert.equal(after.backend.covered, before.backend.covered)
    assert.equal(after.backend.verified, 0)
    const report = strictJson(readFileSync(join(after.directory, 'report.json'), 'utf8'))
    assert.partialDeepStrictEqual(report, {
      backend: {
        modules: [
          {
            areas: [
              {
                rows: [
                  {
                    execution: 'inconclusive',
                    tests: [{ attempts: [{ ...attempt, execution: 'inconclusive' }] }],
                  },
                ],
              },
            ],
          },
        ],
      },
    })
    save('gate.json', { delivery, required: [{ ...requirement, runs: [run] }] })
    assert.partialDeepStrictEqual(
      await automationCommand(root, ['gate', 'linked.json', 'gate.json']),
      {
        passed: false,
        results: [
          { status: 'incomplete', attemptIssues: [{ run, reason: 'comparison-not-checked' }] },
        ],
      },
    )
    save('gate.json', {
      delivery,
      required: [{ ...requirement, runs: [run] }],
      review: 'review.json',
      controlToken,
    })
    await assert.rejects(
      automationCommand(root, ['gate', 'linked.json', 'gate.json']),
      /demonstrated contrast/,
    )
    await assert.rejects(
      linkCommand(root, ['--record-inconclusive', 'linked.json', 'review.json']),
      /Repeated/,
    )
  }
})

test('a mixed batch retains completed comparisons and records only the interrupted pair as unchecked', async (t) => {
  const { root, plan, review, link, save } = fixture(t)
  const controlRepeat = completed(controlToken, 'control-run', 8, 1)
  const mutationRepeat = completed(mutationToken, 'mutation-run', 5, 1)
  plan([controlRepeat, good], [pending, mutationRepeat])
  for (const [side, run, terminal] of [
    ['baseline', 'control-run', 'passed'],
    ['contrast', 'mutation-run', 'failed'],
  ] as const) {
    const { delivery } = await review(side)
    const imported = await link()
    const observations = imported.observations.toSorted((first, second) =>
      first.run.localeCompare(second.run),
    )
    const runs = [0, 1].map((repeat) => JSON.stringify([run, repeat, 0]))
    assert.deepEqual(observations, [
      {
        binding: 'B1',
        delivery,
        testRevision: 't1',
        run: runs[0],
        checked: false,
        outcome: 'inconclusive',
      },
      {
        binding: 'B1',
        delivery,
        testRevision: 't1',
        run: runs[1],
        checked: true,
        outcome: terminal,
      },
    ])
    save('linked.json', imported)
    save('gate.json', { delivery, required: [{ ...requirement, runs }] })
    assert.partialDeepStrictEqual(
      await automationCommand(root, ['gate', 'linked.json', 'gate.json']),
      {
        passed: false,
        results: [{ attemptIssues: [{ run: runs[0], reason: 'comparison-not-checked' }] }],
      },
    )
  }
})

test('the control may be interrupted when its paired challenge still proves the declared failure', async (t) => {
  const { plan, review, link } = fixture(t)
  for (const challenge of [bad, pending]) {
    plan([interrupted(good)], [challenge])
    await review('contrast')
    assert.partialDeepStrictEqual((await link()).observations, [
      { checked: false, outcome: 'inconclusive' },
    ])
  }
})

interface InvalidBatch {
  name: string
  baseline: Trace[]
  contrast: Trace[]
  baselineExpected?: Attempt[]
  contrastExpected?: Attempt[]
  reason: RegExp
}

const controlRepeat = completed(controlToken, 'control-run', 8, 1)
const mutationRepeat = completed(mutationToken, 'mutation-run', 5, 1)
const badControl = completed(controlToken, 'control-run', 5)
const successfulMutation = completed(mutationToken, 'mutation-run', 8)
const wrongComparison: Trace = {
  ...good,
  events: good.events.map((event) =>
    event.kind === 'comparison' ? { ...event, expected: { kind: 'observed', sequence: 1 } } : event,
  ),
}
const wrongFailure: Trace = {
  ...bad,
  events: [
    { kind: 'observation', sequence: 1, subject, value: 5 },
    { kind: 'observation', sequence: 2, subject: { ...subject, field: 'other' }, value: 5 },
    { kind: 'comparison', sequence: 3, actual: 2, expected: { kind: 'literal', value: 8 } },
  ],
  terminal: { kind: 'failed', sequence: 3 },
}

const invalidBatches: InvalidBatch[] = [
  {
    name: 'a missing expected trace',
    baseline: [],
    contrast: [pending],
    baselineExpected: [good.attempt],
    reason: /reconciled and paired/,
  },
  {
    name: 'a duplicated expected attempt',
    baseline: [good],
    contrast: [pending],
    contrastExpected: [pending.attempt, pending.attempt],
    reason: /reconciled and paired/,
  },
  {
    name: 'an identical trace duplicated in another file',
    baseline: [good],
    contrast: [pending, pending],
    contrastExpected: [pending.attempt],
    reason: /reconciled and paired/,
  },
  {
    name: 'an extra attempt',
    baseline: [good],
    contrast: [pending, mutationRepeat],
    contrastExpected: [pending.attempt],
    reason: /reconciled and paired/,
  },
  {
    name: 'an attempt with no paired logical identity',
    baseline: [controlRepeat],
    contrast: [pending],
    reason: /reconciled and paired/,
  },
  {
    name: 'an old-delivery trace in an otherwise complete pair',
    baseline: [good, { ...good, delivery: mutationToken }],
    contrast: [pending],
    baselineExpected: [good.attempt],
    reason: /reconciled and paired/,
  },
  {
    name: 'an unstable batch',
    baseline: [good, completed(controlToken, 'control-run', 5, 1)],
    contrast: [pending, mutationRepeat],
    reason: /unstable cases/,
  },
  {
    name: 'a skipped execution paired with an interrupted trace',
    baseline: [{ ...good, events: [], terminal: { kind: 'skipped', code: 'excluded' } }],
    contrast: [pending],
    reason: /reconciled and paired/,
  },
  {
    name: 'invalid events ending as interrupted',
    baseline: [good],
    contrast: [{ ...pending, events: bad.events }],
    reason: /reconciled and paired/,
  },
  {
    name: 'a failed control paired with an interrupted challenge',
    baseline: [badControl],
    contrast: [pending],
    reason: /Unexpected terminal on baseline/,
  },
  {
    name: 'a challenge that passes paired with an interrupted control',
    baseline: [interrupted(good)],
    contrast: [successfulMutation],
    reason: /Unexpected terminal on contrast/,
  },
  {
    name: 'a challenge that failed on another field paired with an interrupted control',
    baseline: [interrupted(good)],
    contrast: [wrongFailure],
    reason: /Missing declared comparison on contrast/,
  },
  {
    name: 'a weakened comparison in the completed control',
    baseline: [wrongComparison],
    contrast: [pending],
    reason: /Unexpected declared comparison/,
  },
  {
    name: 'a wrong observed effect before interruption',
    baseline: [good],
    contrast: [{ ...pending, events: successfulMutation.events.slice(0, 1) }],
    reason: /Unexpected declared effect/,
  },
  {
    name: 'an unrelated failure in another completed pair',
    baseline: [good, controlRepeat],
    contrast: [pending, { ...wrongFailure, attempt: mutationRepeat.attempt }],
    reason: /Only interrupted comparisons/,
  },
  {
    name: 'an explicitly reversed completed contrast',
    baseline: [badControl],
    contrast: [successfulMutation],
    reason: /reversed-control/,
  },
]

for (const item of invalidBatches) {
  test('inconclusive recording rejects ' + item.name, async (t) => {
    const { plan, review, link } = fixture(t)
    plan(item.baseline, item.contrast, item.baselineExpected, item.contrastExpected)
    await review()
    await assert.rejects(link(), item.reason)
  })
}

test('inconclusive recording requires the same reviewed identities, evidence and exact rule', async (t) => {
  const { plan, review, link, save } = fixture(t)
  plan()
  const record = await review()
  for (const [change, reason] of [
    [{ evidenceHash: 'stale' }, /exact evidence hash/],
    [{ side: 'contrast' }, /deployment identities/],
    [{ counterpart: { ...mutation, components: {} } }, /component revisions/],
    [{ counterpart: { ...mutation, components: { api: 'other-build' } } }, /deployment identities/],
    [{ approved: { ...record.link.approved, expected: 5 } }, /exact rule/],
    [{ project: 'other' }, /mismatch: project/],
  ] as const) {
    save('review.json', { schema: 1, delivery: control, links: [{ ...record.link, ...change }] })
    await assert.rejects(link(), reason)
  }
})

test('contrast collection and reviewed imports reject repeated JSON keys at each input boundary', async (t) => {
  const { root, plan, review, link } = fixture(t)
  plan()
  await review()
  for (const [file, field] of [
    ['map.json', 'delivery'],
    ['review.json', 'links'],
    ['plan.json', 'contrast'],
    ['facts.json', 'sources'],
    [`${controlToken}-0.json`, 'terminal'],
    [`${mutationToken}-0.json`, 'delivery'],
  ] as const) {
    const path = join(root, file)
    const valid = readFileSync(path, 'utf8')
    writeFileSync(path, `{"${field}":null,${valid.slice(1)}`)
    await assert.rejects(link(), /Repeated automation JSON field/)
    writeFileSync(path, valid)
  }
  assert.equal((await link()).observations.length, 1)
})
