import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { digest } from '../../src/core/shared/hash.js'
import { adoptCommand } from '../../src/modules/automation/adopt.js'
import { dataAttemptKey } from '../../src/modules/automation/api/data/attempt.js'
import { contrastCommand } from '../../src/modules/automation/collect.js'
import { automationCommand } from '../../src/modules/automation/index.js'
import { deliveryIdentity, linkCommand } from '../../src/modules/automation/link.js'
import { initializeWorkspace } from '../../src/modules/automation/project/workspace.js'
import { productMapCommand } from '../../src/modules/product-map/index.js'

function temporary(t: TestContext) {
  const base = mkdtempSync(join(tmpdir(), 'qa-bridge-'))
  t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 3 }))
  const input = join(base, 'input')
  mkdirSync(input)
  return {
    base,
    input,
    save: (name: string, data: unknown) =>
      writeFileSync(join(input, name + '.json'), JSON.stringify(data)),
  }
}

test('adoption checks the preview against the full local inventory and leaves the source untouched', (t) => {
  const { base, input, save } = temporary(t)
  const workspace = join(base, 'copies')
  initializeWorkspace(input, workspace)
  save('package', { name: 'local' })
  const spec = join(input, 'booking.spec.ts')
  writeFileSync(spec, 'original')
  const args = [workspace, input, 'playwright', 'booking-web', 'booking']
  const preview = adoptCommand(input, args)
  assert.equal(preview.status, 'preview')
  assert.equal(existsSync(preview.copy), false)
  writeFileSync(spec, 'changed')
  assert.throws(() => adoptCommand(input, [...args, preview.fingerprint]), /Stale/)
  const plan = adoptCommand(input, args)
  assert.equal(adoptCommand(input, [...args, plan.fingerprint]).status, 'staged')
  assert.equal(readFileSync(join(plan.copy, 'booking.spec.ts'), 'utf8'), 'changed')
  assert.ok(!existsSync(join(input, 'tools')))
  assert.ok(existsSync(join(plan.copy, 'tools', 'manifest.json')))
  assert.throws(() => adoptCommand(input, args), /fresh destination/)
  save('.qa-automation-project', { schema: 1 })
  assert.equal(
    adoptCommand(input, [workspace, input, 'api', 'booking-api', 'booking']).status,
    'blocked',
  )
})

const deployment = (version: string) => ({
  organization: 'qa',
  product: 'warehouse',
  environment: 'lab',
  profile: 'standard',
  version,
  components: { api: version === 'good' ? 'build-a' : 'build-b', portal: 'w1' },
})
const token = (version: string) => deliveryIdentity(deployment(version)).token

test('canonical deployment identity is independent of component order but tracks each build', async (t) => {
  const { input, save } = temporary(t)
  const current = deployment('good')
  save('delivery', { ...current, components: { portal: 'w1', api: 'build-a' } })
  assert.deepEqual(await automationCommand(input, ['identity', 'delivery.json']), {
    delivery: current,
    token: token('good'),
  })
  assert.notEqual(
    token('good'),
    deliveryIdentity({ ...current, components: { ...current.components, portal: 'w2' } }).token,
  )
})

test('imports a reviewed contrast for a present null and refuses a missing approval or control field', async (t) => {
  const { input, save } = temporary(t)
  const scope = {
    organization: 'qa',
    product: 'warehouse',
    environment: 'lab',
    profile: 'api',
    project: 'warehouse-api',
    testRevision: 't4',
  }
  const attempt = { run: 'R1', caseId: 'A1', repeat: 0, retry: 0 }
  const subject = { stage: 'api', target: 'response', field: 'location' }
  const criterion = {
    id: 'C1',
    revision: '4',
    layer: 'backend',
    module: 'Storage',
    area: 'Stock',
    expected: 'An unassigned item includes a null location',
    source: 'rules#nullable-location',
    authority: 'approved',
    reviewer: 'owner',
    mode: 'automated',
    risk: 'high',
  }
  save('facts', {
    id: attempt.caseId,
    product: scope.product,
    criterion: criterion.id,
    revision: criterion.revision,
    layer: criterion.layer,
    subject: subject.field,
    authorization: 'lab',
    feasibility: 'repeatable',
    value: 'recurring',
    sources: [
      {
        kind: 'requirement',
        ref: criterion.source,
        revision: criterion.revision,
        status: 'approved',
        reviewer: criterion.reviewer,
        expected: null,
      },
    ],
  })
  const batch = (version: string) => ({
    delivery: token(version),
    expected: [attempt],
    files: [version + '.json'],
  })
  save('plan', {
    schema: 1,
    facts: 'facts.json',
    scope,
    baseline: batch('good'),
    contrast: batch('bad'),
  })
  const trace = (version: string, value: unknown) => ({
    scope,
    delivery: token(version),
    attempt,
    events: [
      { kind: 'observation', sequence: 1, subject, value },
      { kind: 'comparison', sequence: 2, actual: 1, expected: { kind: 'literal', value: null } },
    ],
    terminal: value === null ? { kind: 'passed' } : { kind: 'failed', sequence: 2 },
  })
  save('good', trace('good', null))
  save('bad', trace('bad', 'zone-a'))
  const proof = await contrastCommand(input, ['plan.json'])
  assert.equal(proof.verdict, 'demonstrated')
  assert.equal(proof.effect.expected, null)

  const delivery = deployment('good')
  const binding = {
    id: 'B1',
    criterion: criterion.id,
    revision: criterion.revision,
    test: attempt.caseId,
    kind: 'automated',
    status: 'reviewed',
    reviewer: 'qa',
    assertion: 'location is present and null',
    testRevision: scope.testRevision,
  }
  const approved = {
    rule: criterion.expected,
    assertion: binding.assertion,
    subject: subject.field,
  }
  const link = {
    binding: binding.id,
    project: scope.project,
    plan: 'plan.json',
    side: 'baseline',
    counterpart: deployment('bad'),
    reviewer: binding.reviewer,
    evidenceHash: proof.evidenceHash,
  }
  save('map', { schema: 1, delivery, criteria: [criterion], bindings: [binding], observations: [] })
  const review = (expectation: unknown) => {
    save('review', { schema: 1, delivery, links: [{ ...link, approved: expectation }] })
    return linkCommand(input, ['map.json', 'review.json'])
  }
  assert.equal((await review({ ...approved, expected: null })).observations[0]?.outcome, 'passed')
  await assert.rejects(review(approved), /approved.expected/u)
  await assert.rejects(review({ ...approved, expected: 'null' }), /approved.expected/u)
  save('bad', trace('bad', { kind: 'missing' }))
  const missingField = await contrastCommand(input, ['plan.json'])
  assert.equal(missingField.verdict, 'demonstrated')
  assert.equal(missingField.effect.expected, null)
  assert.notEqual(missingField.evidenceHash, proof.evidenceHash)
  save('bad', trace('bad', 'zone-a'))
  save('good', trace('good', { kind: 'missing' }))
  assert.notEqual((await contrastCommand(input, ['plan.json'])).verdict, 'demonstrated')
  await assert.rejects(review({ ...approved, expected: null }), /demonstrated contrast/u)
})

test('a real comparison needs an independent rule and a matching trace on both sides', async (t) => {
  const { input, save } = temporary(t)
  const scope = {
    organization: 'qa',
    product: 'warehouse',
    profile: 'api',
    testRevision: 't4',
    environment: 'lab',
    project: 'warehouse-api',
  }
  const attempt = { run: 'R1', caseId: 'A1', repeat: 0, retry: 0 }
  const effect = { stage: 'api', target: 'response', field: 'quantity' }
  const facts = {
    id: 'A1',
    product: 'warehouse',
    criterion: 'C1',
    revision: '4',
    layer: 'backend',
    subject: 'quantity',
    authorization: 'lab',
    feasibility: 'repeatable',
    value: 'recurring',
    sources: [
      {
        kind: 'decision',
        ref: 'rules#2',
        revision: '4',
        status: 'approved',
        reviewer: 'owner',
        expected: 8,
      },
    ],
  }
  save('facts', facts)
  const batch = (delivery: string) => ({
    delivery: token(delivery),
    expected: [attempt],
    files: [delivery + '.json'],
  })
  const plan = {
    schema: 1,
    facts: 'facts.json',
    scope,
    baseline: batch('good'),
    contrast: batch('bad'),
  }
  save('plan', plan)
  for (const [delivery, value] of [
    ['good', 8],
    ['bad', 5],
  ] as const) {
    save(delivery, {
      scope,
      delivery: token(delivery),
      attempt,
      events: [
        { kind: 'observation', sequence: 1, subject: effect, value },
        { kind: 'comparison', sequence: 2, actual: 1, expected: { kind: 'literal', value: 8 } },
      ],
      terminal: value === 8 ? { kind: 'passed' } : { kind: 'failed', sequence: 2 },
    })
  }
  const run = () => contrastCommand(input, ['plan.json'])
  const proof = await run()
  assert.equal(proof.verdict, 'demonstrated')
  save('facts', {
    ...facts,
    sources: facts.sources.map((source) => ({ ...source, expectedOrigin: 'derived' })),
  })
  // Preserve the schema 1 evidence already reviewed before calculation corrections existed.
  assert.equal(
    (await run()).evidenceHash,
    '2a50e787be3c54341749ac957a3eac5053170a5ded8cefa96bfeedfe636c2f02',
  )
  save('facts', facts)
  await verifyLink(input, save, proof.evidenceHash)
  await verifyEntity(input, save)
  await verifyTransition(input, save)
  const old = JSON.parse(readFileSync(join(input, 'bad.json'), 'utf8')) as object
  save('old', { ...old, delivery: 'old' })
  save('plan', { ...plan, contrast: { ...plan.contrast, files: ['bad.json', 'old.json'] } })
  const historic = await run()
  assert.ok(historic.contrast.pendingTraceIndexes.length)
  const links = JSON.parse(readFileSync(join(input, 'links.json'), 'utf8')) as { links: object[] }
  save('links', {
    ...links,
    links: links.links.map((item) => ({ ...item, evidenceHash: historic.evidenceHash })),
  })
  await assert.rejects(
    linkCommand(input, ['map.json', 'links.json']),
    /pending attempts|demonstrated contrast/,
  )
  save('plan', { ...plan, contrast: { ...plan.contrast, files: [] } })
  assert.equal((await run()).verdict, 'inconclusive')
  save('plan', { ...plan, contrast: { ...plan.contrast, files: ['bad.json', 'bad.json'] } })
  assert.equal((await run()).verdict, 'inconclusive')
  save('plan', plan)
  save('facts', { ...facts, id: 'B2' })
  await assert.rejects(run, /another case/)
  save('facts', { ...facts, sources: [] })
  await assert.rejects(run, /independently approved/)
})

async function verifyLink(
  input: string,
  save: (name: string, data: unknown) => void,
  evidenceHash: string,
) {
  const delivery = deployment('good')
  const broken = deployment('bad')
  const criterion = {
    id: 'C1',
    revision: '4',
    layer: 'backend',
    module: 'Storage',
    area: 'Stock',
    expected: 'Eight units remain',
    source: 'rules#2',
    authority: 'approved',
    reviewer: 'owner',
    mode: 'automated',
    risk: 'high',
  }
  const binding = {
    id: 'B1',
    criterion: 'C1',
    revision: '4',
    test: 'A1',
    kind: 'automated',
    status: 'reviewed',
    reviewer: 'qa',
    assertion: 'quantity = 8',
    testRevision: 't4',
  }
  const link = {
    plan: 'plan.json',
    project: 'warehouse-api',
    binding: 'B1',
    side: 'baseline',
    counterpart: broken,
    reviewer: 'qa',
    evidenceHash,
    approved: {
      rule: criterion.expected,
      assertion: binding.assertion,
      subject: 'quantity',
      expected: 8,
    },
  }
  const catalog = {
    schema: 1,
    delivery,
    criteria: [criterion],
    bindings: [binding],
    observations: [],
  }
  const review = { schema: 1, delivery, links: [link] }
  const item = {
    id: 'C1',
    revision: '4',
    layer: 'backend',
    binding: 'B1',
    testRevision: 't4',
    runs: ['["R1",0,0]'],
  }
  const run = () => linkCommand(input, ['map.json', 'links.json'])
  save('map', catalog)
  save('links', review)
  const linked = await run()
  save('linked', linked)
  const freshGate = () => automationCommand(input, ['gate', 'map.json', 'fresh.json'])
  save('fresh', { delivery, required: [item], review: 'links.json' })
  assert.partialDeepStrictEqual(await freshGate(), {
    passed: false,
    verification: 'unverified-control',
  })
  save('fresh', { delivery, required: [item], review: 'links.json', controlToken: token('good') })
  assert.partialDeepStrictEqual(await freshGate(), { passed: true, verification: 'pinned-control' })
  const scheduled = { id: item.id, revision: item.revision, layer: item.layer, runs: item.runs }
  await assert.rejects(
    automationCommand(input, [
      'gate',
      'map.json',
      'fresh.json',
      '--plan=' + join(input, 'planned.json'),
    ]),
    /--plan/,
  )
  const plannedGate = () =>
    automationCommand(input, ['gate', 'map.json', 'fresh.json', '--plan', 'planned.json'])
  save('planned', { schema: 1, delivery, planned: [scheduled, { ...scheduled, id: 'C2' }] })
  assert.partialDeepStrictEqual(await plannedGate(), {
    passed: false,
    verification: 'pinned-control',
    coveragePlan: {
      matched: false,
      planned: 2,
      required: 1,
      missing: ['C2'],
      changed: [],
      unexpected: [],
    },
  })
  save('planned', { schema: 1, delivery, planned: [scheduled] })
  assert.partialDeepStrictEqual(await plannedGate(), {
    passed: true,
    coveragePlan: { matched: true },
  })
  const write = { ...item, dataMode: 'write' }
  save('planned', { schema: 1, delivery, planned: [{ ...scheduled, dataMode: 'write' }] })
  assert.partialDeepStrictEqual(await plannedGate(), {
    passed: false,
    coveragePlan: { changed: ['C1'] },
  })
  save('fresh', { delivery, required: [write], review: 'links.json', controlToken: token('good') })
  await assert.rejects(freshGate(), /requires automation api gate/)
  await assert.rejects(plannedGate(), /requires automation api gate/)
  const apiGate = () =>
    automationCommand(input, [
      'api',
      'gate',
      'map.json',
      'fresh.json',
      '--plan',
      'planned.json',
      '--cleanup',
      'cleanup.json',
    ])
  assert.ok(item.runs[0])
  const attempt = dataAttemptKey({
    delivery: token('good'),
    testRevision: item.testRevision,
    caseId: 'A1',
    run: item.runs[0],
  })
  const receipt = {
    schema: 1,
    reservation: '33e85785-fdcf-45f2-af6f-5d7280e98f33',
    target: 'warehouse-local',
    area: 'trial',
    identity: {
      mission: 'm',
      suite: 'warehouse-api',
      worker: 'worker-1',
      case: 'A1',
      attempt,
    },
    state: 'clean',
    reason: null,
    recovered: false,
    resources: [{ key: 'item', id: '1', reference: 'ref', stage: 'undone' }],
    settlement: 'done',
    observation: 'e1',
    abandonment: null,
  }
  const cleanupLink = {
    criterion: 'C1',
    revision: item.revision,
    binding: item.binding,
    testRevision: item.testRevision,
    run: item.runs[0],
    caseId: 'A1',
    attempt,
    receipt: 'receipt.json',
    sha256: digest(JSON.stringify(receipt)),
  }
  const cleanupIndex = {
    schema: 1,
    delivery,
    mission: 'm',
    suite: 'warehouse-api',
    target: 'warehouse-local',
    reviewer: 'qa',
    links: [cleanupLink],
  }
  save('receipt', receipt)
  save('cleanup', cleanupIndex)
  assert.partialDeepStrictEqual(await apiGate(), {
    passed: true,
    cleanup: { matched: true, checked: 1 },
  })
  save('cleanup', { ...cleanupIndex, links: [{ ...cleanupLink, caseId: 'a-wrong-case' }] })
  await assert.rejects(apiGate(), /captured case and project/)
  const earlier = dataAttemptKey({
    delivery: token('good'),
    testRevision: item.testRevision,
    caseId: 'A1',
    run: JSON.stringify(['R0', 0, 0]),
  })
  const oldReceipt = { ...receipt, identity: { ...receipt.identity, attempt: earlier } }
  save('receipt', oldReceipt)
  save('cleanup', {
    ...cleanupIndex,
    links: [{ ...cleanupLink, attempt: earlier, sha256: digest(JSON.stringify(oldReceipt)) }],
  })
  await assert.rejects(apiGate(), /runner attempt/)
  save('cleanup', cleanupIndex)
  save('receipt', { ...receipt, state: 'pending' })
  await assert.rejects(apiGate(), /hash mismatch/)
  save('fresh', { delivery, required: [item], review: 'links.json', controlToken: token('bad') })
  await assert.rejects(freshGate(), /baseline controlToken/)
  save('fresh', { delivery, required: [item], controlToken: token('good') })
  await assert.rejects(freshGate(), /review path/)
  save('fresh', { delivery, required: [{ ...item, runs: ['made-up'] }], review: 'links.json' })
  await assert.rejects(freshGate(), /fresh comparison/)
  save('fresh', { delivery, required: [item], review: 'links.json' })
  const bad = JSON.parse(readFileSync(join(input, 'bad.json'), 'utf8')) as object
  save('bad', { ...bad, terminal: { kind: 'passed' } })
  await assert.rejects(freshGate(), /demonstrated contrast/)
  save('bad', bad)
  save('scope', { delivery, required: [item] })
  assert.equal(linked.observations[0]?.outcome, 'passed')
  const map = await productMapCommand(input, ['render', 'linked.json'])
  assert.equal(map.backend.covered, 1)
  assert.partialDeepStrictEqual(
    await automationCommand(input, ['gate', 'linked.json', 'scope.json']),
    { passed: true },
  )
  assert.partialDeepStrictEqual(await automationCommand(input, ['document', 'linked.json']), {
    draft: true,
    sections: [{ criterion: 'C1', covered: true }],
  })
  await assert.rejects(linkCommand(input, ['linked.json', 'links.json']), /Repeated/)
  for (const change of [
    { evidenceHash: 'stale' },
    { approved: undefined },
    { approved: { ...link.approved, subject: 'price' } },
    { approved: { ...link.approved, expected: '8' } },
    { approved: { ...link.approved, assertion: 'any quantity' } },
    { reviewer: 'someone-else' },
    { side: 'contrast' },
  ]) {
    save('links', { ...review, links: [{ ...link, ...change }] })
    await assert.rejects(run())
  }
  save('links', review)
  for (const [change, reason] of [
    [{ project: 'wrong' }, /B1 mismatch: project/],
    [{ approved: { ...link.approved, expected: '8' } }, /B1 mismatch: approved.expected/],
    [{ approved: { ...link.approved, subject: 'wrong' } }, /B1 mismatch: approved.subject/],
    [{ approved: { ...link.approved, assertion: 'wrong' } }, /B1 mismatch: approved.assertion/],
    [{ reviewer: 'wrong' }, /B1 mismatch: reviewer/],
  ] as const) {
    save('links', { ...review, links: [{ ...link, ...change }] })
    await assert.rejects(run(), reason)
  }
  save('links', review)
  save('map', { ...catalog, criteria: [{ ...criterion, expected: 'Five units remain' }] })
  await assert.rejects(run(), /exact rule/)
  save('map', { ...catalog, bindings: [{ ...binding, testRevision: 'old' }] })
  await assert.rejects(run(), /binding/)
  const stale = { ...delivery, components: { ...delivery.components, api: 'stale' } }
  save('map', { ...catalog, delivery: stale })
  save('links', { ...review, delivery: stale })
  await assert.rejects(run(), /deployment identities/)
  save('map', catalog)
  save('links', { ...review, links: [{ ...link, counterpart: stale }] })
  await assert.rejects(run(), /deployment identities/)
  save('map', { ...catalog, delivery: broken })
  save('links', {
    ...review,
    delivery: broken,
    links: [{ ...link, counterpart: delivery, side: 'contrast' }],
  })
  save('linked', await run())
  save('scope', { delivery: broken, required: [item] })
  save('fresh', {
    delivery: broken,
    required: [item],
    review: 'links.json',
    controlToken: token('good'),
  })
  assert.partialDeepStrictEqual(await freshGate(), {
    passed: false,
    results: [{ status: 'failed' }],
  })
  save('map', {
    ...catalog,
    delivery: broken,
    observations: [{ ...linked.observations[0], delivery: broken }],
  })
  await assert.rejects(freshGate(), /Conflicting/)
  assert.partialDeepStrictEqual(
    await automationCommand(input, ['gate', 'linked.json', 'scope.json']),
    { passed: false, results: [{ status: 'failed' }] },
  )
  save('map', catalog)
  save('links', review)
}

async function verifyTransition(input: string, save: (name: string, data: unknown) => void) {
  const load = (name: string) => JSON.parse(readFileSync(join(input, name + '.json'), 'utf8'))
  const readback = { resource: '/stock/bin-1', initial: 5 }
  const original = load('facts')
  const originals = { good: load('good'), bad: load('bad') }
  const review = load('links')
  const run = () => contrastCommand(input, ['plan.json'])
  const link = () => linkCommand(input, ['map.json', 'links.json'])
  save('facts', { ...original, readback })
  assert.equal((await run()).verdict, 'inconclusive')
  for (const [name, trace] of Object.entries(originals)) {
    const [reading, comparison] = trace.events
    const subject = { stage: 'persistence', target: readback.resource, field: 'quantity' }
    const before = {
      ...reading,
      subject: { ...reading.subject, target: readback.resource },
      value: 5,
    }
    const events = [
      before,
      { ...reading, subject, sequence: 2 },
      { ...comparison, sequence: 3, actual: 2 },
    ]
    const terminal = name === 'good' ? trace.terminal : { kind: 'failed', sequence: 3 }
    save(name, { ...trace, events, terminal })
  }
  const proof = await run()
  assert.equal(proof.verdict, 'demonstrated')
  const record = { ...review.links[0], evidenceHash: proof.evidenceHash }
  save('links', { ...review, links: [record] })
  await assert.rejects(link, /readback/)
  const approved = { ...record.approved, readback }
  save('links', { ...review, links: [{ ...record, approved }] })
  await link()
  for (const alternative of [
    { ...readback, initial: 0 },
    { ...readback, resource: '/stock/bin-2' },
  ]) {
    save('facts', { ...original, readback: alternative })
    assert.equal((await run()).verdict, 'inconclusive')
  }
  save('facts', { ...original, readback })
  const damaged = load('bad')
  save('bad', { ...damaged, events: damaged.events.slice(1) })
  assert.equal((await run()).verdict, 'inconclusive')
  save('facts', original)
  save('good', originals.good)
  save('bad', originals.bad)
  save('links', review)
}

async function verifyEntity(input: string, save: (name: string, data: unknown) => void) {
  const load = (name: string) => JSON.parse(readFileSync(join(input, name + '.json'), 'utf8'))
  const run = () => contrastCommand(input, ['plan.json'])
  const link = () => linkCommand(input, ['map.json', 'links.json'])
  const original = load('facts')
  const before = { good: load('good'), bad: load('bad') }
  const review = load('links')
  const entity = { field: 'bin', value: 12 }
  save('facts', { ...original, entity })
  assert.partialDeepStrictEqual(await run(), { verdict: 'inconclusive', reason: 'entity-unproven' })
  for (const [name, trace] of Object.entries(before)) {
    const [reading, comparison] = trace.events
    const identified = {
      ...reading,
      subject: { ...reading.subject, field: entity.field },
      value: 12,
    }
    const events = [
      identified,
      { ...reading, sequence: 2 },
      { ...comparison, sequence: 3, actual: 2 },
    ]
    const terminal = name === 'good' ? trace.terminal : { kind: 'failed', sequence: 3 }
    save(name, { ...trace, events, terminal })
  }
  const proof = await run()
  assert.equal(proof.verdict, 'demonstrated')
  const binding = { ...review.links[0], evidenceHash: proof.evidenceHash }
  const publish = (id: unknown) =>
    save('links', {
      ...review,
      links: [{ ...binding, approved: { ...binding.approved, entity: id } }],
    })
  for (const id of [undefined, { ...entity, value: '12' }, { ...entity, field: 'another' }]) {
    publish(id)
    await assert.rejects(link, /approved.entity/)
  }
  publish(entity)
  assert.equal((await link()).observations[0]?.checked, true)
  for (const name of ['bad', 'good']) {
    const captured = load(name)
    for (const wrong of [11, '12', null]) {
      const [first, ...rest] = captured.events
      save(name, { ...captured, events: [{ ...first, value: wrong }, ...rest] })
      assert.partialDeepStrictEqual(await run(), {
        verdict: 'inconclusive',
        reason: 'entity-unproven',
      })
      await assert.rejects(link, /demonstrated contrast/)
    }
    save(name, captured)
  }
  save('facts', original)
  save('good', before.good)
  save('bad', before.bad)
  save('links', review)
}
