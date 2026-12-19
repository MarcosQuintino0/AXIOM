import assert from 'node:assert/strict'
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { attribute } from '../../scripts/observatory/missions/attribution.js'
import {
  missionFolder,
  runMissions,
  writeMissionPanel,
} from '../../scripts/observatory/missions/cli.js'
import { buildReport, recommend } from '../../scripts/observatory/missions/compare.js'
import { armCost, sumMetric } from '../../scripts/observatory/missions/cost.js'
import { importRecords, parseRecord, readStore } from '../../scripts/observatory/missions/ledger.js'
import {
  amount,
  decide,
  fraction,
  importLegacy,
} from '../../scripts/observatory/missions/legacy.js'
import type {
  MissionRecord,
  Stage,
  StageRecord,
  StageResult,
  Usage,
} from '../../scripts/observatory/missions/types.js'
import { stages } from '../../scripts/observatory/missions/types.js'
import { renderMissions } from '../../scripts/observatory/missions/view.js'

const published = 'evals/results/operacao-20261218.md'
const usage: Usage = { input: 10, output: 5, cacheRead: 3, cacheWrite: 2 }

function step(stage: Stage, result: StageResult = 'pass', extra: Partial<StageRecord> = {}) {
  const item: StageRecord = {
    stage,
    objective: 'synthetic objective',
    permission: 'read-only lab',
    action: 'synthetic action',
    proof: 'proof/' + stage,
    result,
    durationMs: 100,
    usage,
    failures: result === 'fail' ? ['synthetic divergence'] : [],
    ...extra,
  }
  return item
}

const operatorStages = stages.slice(0, 5)
const judgeStages = stages.slice(5)

function record(extra: Partial<MissionRecord> = {}): MissionRecord {
  return {
    schema: 'qa-mission/1',
    date: '2026-12-18',
    protocol: 'synthetic-protocol',
    sha: 'abc1234',
    package: 'qa-intelligence',
    client: 'client-a',
    model: 'model-a',
    effort: { requested: 'high', observed: 'not-measured' },
    configuration: 'default',
    product: 'product-x',
    delivery: '03',
    family: 'family-1',
    mission: 'mission-1',
    arm: 'reference',
    pair: 'pair-1',
    attempt: 1,
    agent: 'operator-1',
    role: 'operator',
    stages: operatorStages.map((name) => step(name)),
    verdict: 'correct',
    proven: true,
    humanMs: 'not-applicable',
    interventions: 0,
    clientCost: { amount: 0.05, currency: 'USD' },
    ...extra,
  }
}

function judge(extra: Partial<MissionRecord> = {}): MissionRecord {
  return record({
    agent: 'judge-1',
    clientCost: { amount: 'not-applicable', currency: null },
    role: 'judge',
    stages: judgeStages.map((name) => step(name)),
    ...extra,
  })
}

function temporary() {
  return mkdtempSync(join(tmpdir(), 'missions-'))
}

test('attributes one synthetic failure per stage to that stage', () => {
  for (const [index, stage] of stages.entries()) {
    const swap = (item: StageRecord) => (item.stage === stage ? step(stage, 'fail') : item)
    const operator = record()
    const reviewer = judge()
    const result = attribute([
      { ...operator, stages: operator.stages.map(swap) },
      { ...reviewer, stages: reviewer.stages.map(swap) },
    ])
    assert.equal(result.first, stage)
    assert.deepEqual(result.affected, stages.slice(index + 1))
    const expected = judgeStages.some((name) => name === stage) ? ['judge-only-divergence'] : []
    assert.deepEqual(result.uncertain, expected)
  }
})

test('marks the cause uncertain when earlier stages or proof are missing', () => {
  const unobserved = record({
    stages: [step('interpretation', 'not-measured'), step('planning', 'fail', { proof: null })],
  })
  assert.deepEqual(attribute([unobserved]).uncertain, ['earlier-stage-unobserved', 'missing-proof'])
  const skipped = record({ stages: [step('execution', 'technical-failure')] })
  assert.deepEqual(attribute([skipped]).uncertain, [
    'earlier-stage-unobserved',
    'technical-failure',
  ])
  const quiet = record({ stages: [step('interpretation', 'not-measured')] })
  assert.deepEqual(attribute([quiet]), {
    first: null,
    affected: [],
    uncertain: ['earlier-stage-unobserved'],
  })
  assert.deepEqual(attribute([record()]), { first: null, affected: [], uncertain: [] })
})

test('rejects invalid records before writing', () => {
  assert.throws(() => parseRecord({ ...record(), extra: 1 }), /Mission record/)
  assert.throws(() => parseRecord(record({ date: '2026-02-30' })), /Invalid calendar date/)
  const reversed = record({ stages: [step('planning'), step('interpretation')] })
  assert.throws(() => parseRecord(reversed), /canonical order/)
  const repeated = record({ stages: [step('planning'), step('planning')] })
  assert.throws(() => parseRecord(repeated), /canonical order/)
})

test('reimports without duplicating and never overwrites a stored attempt', () => {
  const folder = temporary()
  try {
    assert.deepEqual(importRecords(folder, [record(), judge()]), { added: 2, duplicates: 0 })
    assert.deepEqual(importRecords(folder, [record(), judge()]), { added: 0, duplicates: 2 })
    assert.equal(readdirSync(folder).length, 2)
    const conflict = [record({ attempt: 3 }), record({ verdict: 'incorrect' })]
    assert.throws(() => importRecords(folder, conflict), /Conflicting record/)
    assert.equal(readdirSync(folder).length, 2)
    assert.throws(
      () => importRecords(folder, [record({ attempt: 2 }), record({ attempt: 2 })]),
      /Duplicate attempt/,
    )
    assert.deepEqual(importRecords(folder, record({ attempt: 2 })), { added: 1, duplicates: 0 })
    assert.equal(readStore(folder).records.length, 3)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

test('keeps incompatible schema versions apart', () => {
  const folder = temporary()
  try {
    writeFileSync(join(folder, 'future.json'), JSON.stringify({ schema: 'qa-mission/2' }))
    writeFileSync(join(folder, 'loose.json'), JSON.stringify([1]))
    const report = buildReport(readStore(folder))
    assert.deepEqual(report.incompatible, [
      { file: 'future.json', schema: 'qa-mission/2' },
      { file: 'loose.json', schema: 'unknown' },
    ])
    assert.match(renderMissions(report), /Versões incompatíveis/)
    assert.deepEqual(readStore(join(folder, 'absent')).records, [])
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

test('divides every attempt and agent of the arm by proven missions', () => {
  const cost = armCost([
    record({ attempt: 1, verdict: 'incorrect', proven: false }),
    record({ attempt: 2 }),
    record({ agent: 'helper', role: 'preparation', stages: [step('planning')] }),
    judge({ attempt: 2 }),
    record({ mission: 'mission-2', humanMs: 50 }),
  ])
  assert.deepEqual(cost.operator, {
    input: 150,
    output: 75,
    cacheRead: 45,
    cacheWrite: 30,
    total: 300,
  })
  assert.equal(cost.judge.total, 40)
  assert.equal(cost.preparation.total, 20)
  assert.equal(cost.proven, 2)
  assert.equal(cost.tokensPerProven, 150)
  assert.equal(cost.reason, 'ok')
  assert.equal(cost.medianMs, 750)
  assert.equal(cost.humanMs, 50)
  assert.equal(cost.interventions, 0)
  assert.equal(cost.currency, 'USD')
})

test('missing counters block any economy claim', () => {
  const lost = step('execution', 'technical-failure', {
    usage: { ...usage, output: 'technical-failure' },
    durationMs: 'not-measured',
  })
  const cost = armCost([record({ stages: [step('interpretation'), lost] })])
  assert.equal(cost.reason, 'incomplete')
  assert.equal(cost.operator.output, null)
  assert.equal(cost.operator.total, null)
  assert.equal(cost.tokensPerProven, null)
  assert.equal(cost.medianMs, null)
  assert.equal(sumMetric([0, 'not-applicable']), 0)
  assert.equal(sumMetric(['not-measured']), null)
  const mixed = armCost([
    record(),
    record({ mission: 'other', clientCost: { amount: 1, currency: 'BRL' } }),
  ])
  assert.equal(mixed.clientCost, null)
  const report = buildReport({
    records: [record({ stages: [lost] })],
    legacy: [],
    incompatible: [],
  })
  assert.equal(report.series[0]?.economy, 'not-claimable')
  assert.match(renderMissions(report), /não alegue economia/)
})

test('no proven mission keeps the total and an undefined ratio, including an expensive abandonment', () => {
  const heavy = step('execution', 'fail', { usage: { ...usage, input: 9000 } })
  const cost = armCost([
    record({
      verdict: 'abandoned',
      proven: false,
      stages: [step('interpretation'), step('planning'), heavy],
    }),
    record({ mission: 'mission-2', verdict: 'incorrect', proven: false }),
  ])
  assert.equal(cost.reason, 'no-successes')
  assert.equal(cost.proven, 0)
  assert.equal(cost.abandoned, 1)
  assert.equal(cost.operator.total, 9000 - 10 + 20 * 3 + 20 * 5)
  assert.equal(cost.tokensPerProven, null)
  const report = buildReport({
    records: [record({ verdict: 'abandoned', proven: false })],
    legacy: [],
    incompatible: [],
  })
  assert.match(renderMissions(report), /zero sucessos/)
})

test('compares versions inside one series and splits protocol, client or task changes', () => {
  const failing = operatorStages.map((name) => step(name, name === 'execution' ? 'fail' : 'pass'))
  const records = [
    record(),
    record({ mission: 'mission-2', verdict: 'incorrect', proven: false }),
    record({
      arm: 'candidate',
      sha: 'def5678',
      date: '2026-12-19',
      verdict: 'incorrect',
      proven: false,
      stages: failing,
    }),
    record({ arm: 'candidate', sha: 'def5678', date: '2026-12-19', mission: 'mission-2' }),
    record({ protocol: 'other-protocol' }),
    record({ client: 'client-b' }),
    record({ sha: 'fff0000', mission: 'mission-3' }),
  ]
  const report = buildReport({ records, legacy: [], incompatible: [] })
  assert.equal(report.series.length, 4)
  const main = report.series.find((item) => item.versions.length === 2)
  const [before, after] = main?.versions ?? []
  assert.deepEqual(before?.regressions, [])
  assert.deepEqual(after?.regressions, ['mission-1'])
  assert.deepEqual(after?.gains, ['mission-2'])
  assert.equal(after?.components.find((item) => item.stage === 'execution')?.firstFailures, 1)
  assert.equal(after?.action, 'investigate-regression')
  assert.equal(main?.economy, 'claimable')
  const html = renderMissions(report)
  assert.match(html, /Primeira falha observável/)
  assert.match(html, /Investigar a regressão/)
})

test('recommends the next action from gaps, uncertainty and stage failures', () => {
  const base = buildReport({ records: [record()], legacy: [], incompatible: [] }).series[0]
    ?.versions[0]
  assert.ok(base)
  assert.equal(base.action, 'keep-monitoring')
  const failed = base.components.map((item) =>
    item.stage === 'report' ? { ...item, firstFailures: 1 } : item,
  )
  assert.equal(recommend({ ...base, components: failed }), 'review-report')
  const doubtful = failed.map((item) =>
    item.stage === 'report' ? { ...item, uncertain: 1 } : item,
  )
  assert.equal(recommend({ ...base, components: doubtful }), 'reduce-uncertainty')
  assert.match(
    renderMissions({
      series: [
        {
          protocol: 'p',
          client: 'c',
          tasks: [],
          economy: 'claimable',
          versions: [{ ...base, action: 'review-report' }],
        },
      ],
      legacy: [],
      incompatible: [],
    }),
    /Revisar a etapa Relato/,
  )
})

test('imports the published EXP-0008 aggregate and reproduces its decision', () => {
  const summary = importLegacy(published)
  const status = Object.fromEntries(summary.criteria.map((item) => [item.name, item]))
  assert.equal(status.labels?.detail, '12/12')
  assert.equal(status.proven?.detail, '11/12')
  assert.equal(status.proven?.status, 'pass')
  assert.equal(status.gaps?.detail, '1/2')
  assert.equal(status.gaps?.status, 'fail')
  assert.equal(status['token-growth']?.status, 'fail')
  assert.equal(status['net-gains']?.status, 'not-measured')
  assert.equal(summary.decision, 'keep-reference')
  assert.equal(summary.indicators.length, 12)
  // Aggregate only: no pairs, attempts or stage records are created from published prose.
  assert.deepEqual(Object.keys(summary).sort(), [
    'criteria',
    'decision',
    'digest',
    'indicators',
    'schema',
    'source',
  ])
})

test('legacy decisions distinguish adoption, rejection and missing data', () => {
  const pass = (name: string) => ({ name, status: 'pass' as const, detail: '' })
  const names = [
    'proven',
    'controls',
    'gaps',
    'token-growth',
    'routing',
    'critical',
    'scope',
    'objectives',
  ]
  assert.equal(decide([...names.map(pass), pass('median-drop')]), 'adopt-candidate')
  assert.equal(decide(names.map(pass)), 'undetermined')
  const slow = ['median-drop', 'net-gains'].map((name) => ({
    name,
    status: 'fail' as const,
    detail: '',
  }))
  assert.equal(decide([...names.map(pass), ...slow]), 'keep-reference')
  assert.deepEqual(fraction('11/12'), { passed: 11, total: 12 })
  assert.equal(fraction('US$ 0,69'), null)
  assert.equal(fraction('1/0'), null)
  assert.equal(fraction('5/4'), null)
  assert.equal(amount('194.322'), 194322)
  assert.equal(amount('34,0 s'), 34)
  assert.equal(amount('n/d'), null)
})

test('the measure command imports, reimports, reports and renders the panel', () => {
  const root = temporary()
  try {
    mkdirSync(join(root, 'evals', 'results'), { recursive: true })
    cpSync(published, join(root, published))
    writeFileSync(join(root, 'records.json'), JSON.stringify([record(), judge()]))
    assert.deepEqual(runMissions(root, ['import', 'records.json']), { added: 2, duplicates: 0 })
    assert.deepEqual(runMissions(root, ['import', 'records.json']), { added: 0, duplicates: 2 })
    const first = runMissions(root, ['legacy', published])
    assert.ok(
      typeof first === 'object' && first !== null && 'status' in first && first.status === 'added',
    )
    cpSync(published, join(root, 'renamed.md'))
    const again = runMissions(root, ['legacy', 'renamed.md'])
    assert.ok(
      typeof again === 'object' &&
        again !== null &&
        'status' in again &&
        again.status === 'duplicate',
    )
    const report = buildReport(readStore(missionFolder(root)))
    assert.equal(report.legacy.length, 1)
    assert.equal(report.series.length, 1)
    assert.ok(runMissions(root, ['report']))
    runMissions(root, ['dashboard'])
    const html = readFileSync(writeMissionPanel(root), 'utf8')
    assert.match(html, /Histórico agregado/)
    assert.match(html, /keep-reference/)
    writeFileSync(join(missionFolder(root), 'bad.json'), JSON.stringify({ schema: 'qa-mission/1' }))
    assert.throws(() => writeMissionPanel(root), /Invalid mission record: bad.json/)
    assert.match(
      readFileSync(join(root, 'artifacts', 'observatory', 'missions.html'), 'utf8'),
      /Invalid mission record/,
    )
    assert.throws(() => runMissions(root, ['unknown']), /Use measure -- missions/)
    writeFileSync(join(root, 'empty.md'), 'no table\n')
    assert.throws(() => runMissions(root, ['legacy', 'empty.md']), /No indicator table/)
    writeFileSync(join(root, 'partial.md'), '| Veredito com prova aceita | 10/12 | 11/12 |\n')
    const partial = importLegacy('partial.md', join(root, 'partial.md'))
    assert.equal(partial.decision, 'undetermined')
    assert.equal(partial.criteria.find((item) => item.name === 'gaps')?.status, 'not-measured')
    assert.equal(partial.criteria.find((item) => item.name === 'token-growth')?.detail, 'missing')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('escapes record text in the panel', () => {
  const html = renderMissions(
    buildReport({
      records: [record({ mission: '<script>x</script>', arm: '<b>' })],
      legacy: [],
      incompatible: [],
    }),
  )
  assert.ok(!html.includes('<script>x'))
})

test('isolates the client context and product before matching mission IDs', () => {
  for (const change of [
    { product: 'p2' },
    { delivery: '2' },
    { model: 'new' },
    { configuration: 'other' },
    { effort: { requested: 'low', observed: 'not-measured' } },
  ]) {
    const store = { records: [record(), record(change)], legacy: [], incompatible: [] }
    assert.equal(buildReport(store).series.length, 2)
  }
  for (const change of [{ family: 'f2' }, { pair: 'p2' }]) {
    assert.throws(() => armCost([record(), record(change)]), /Ambiguous mission/)
    const records = [record(), record({ ...change, sha: 'def3210' })]
    assert.equal(buildReport({ records, legacy: [], incompatible: [] }).series.length, 2)
  }
})

test('rejects ambiguous imports before they can disable a report', () => {
  const folder = temporary()
  try {
    const changed = record({ family: 'other' })
    assert.throws(() => importRecords(folder, [record(), changed]), /Ambiguous mission/)
    assert.equal(readStore(folder).records.length, 0)
    importRecords(folder, record())
    assert.throws(() => importRecords(folder, changed), /Ambiguous mission/)
    assert.equal(buildReport(readStore(folder)).series.length, 1)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})
test('applicable currency survives a judge with no separate cost', () => {
  const total = armCost([
    record(),
    judge({ clientCost: { amount: 'not-applicable', currency: null } }),
  ])
  assert.equal(total.clientCost, 0.05)
  assert.equal(total.currency, 'USD')
})
test('regression requires investigation even with no attributed stage', () => {
  const later = record({ date: '2026-12-19', sha: 'def5678', verdict: 'incorrect', proven: false })
  const r = buildReport({ records: [record(), later], legacy: [], incompatible: [] })
  assert.equal(r.series[0]?.versions[1]?.action, 'investigate-regression')
})

test('orders tied arms explicitly, irrespective of import order', () => {
  const a = record()
  const b = record({ arm: 'candidate', verdict: 'incorrect', proven: false })
  for (const records of [
    [a, b],
    [b, a],
  ]) {
    const versions = buildReport({ records, legacy: [], incompatible: [] }).series[0]?.versions
    assert.equal(versions?.[0]?.arm, 'reference')
    assert.deepEqual(versions?.[1]?.regressions, ['mission-1'])
  }
})
test('missing operator data prevent an economy claim', () => {
  for (const records of [
    [judge()],
    [record({ attempt: 3 })],
    [judge({ attempt: 1 }), record({ attempt: 2 }), judge({ attempt: 2 })],
    [record(), judge({ attempt: 2 })],
    [record(), judge({ mission: 'other' })],
  ]) {
    const cost = armCost(records)
    assert.equal(cost.reason, 'incomplete')
    assert.equal(cost.tokensPerProven, null)
    assert.equal(cost.operator.total, null)
    assert.equal(cost.medianMs, null)
  }
})

test('missing decision cannot imply regression or improvement', () => {
  for (const verdict of ['not-measured', 'technical-failure', 'not-applicable'] as const) {
    const gap = judge({ arm: 'candidate', verdict, proven: false })
    const records = [record(), record({ arm: 'candidate' }), gap]
    const version = buildReport({ records, legacy: [], incompatible: [] }).series[0]?.versions[1]
    assert.deepEqual(version?.regressions, [])
    assert.equal(version?.action, 'complete-measurements')
  }
})

test('never credits absent operator measurements as a zero cost', () => {
  const na = 'not-applicable'
  const all: Usage = { input: na, output: na, cacheWrite: na, cacheRead: na }
  for (const fields of [
    { usage: all, durationMs: na },
    { usage: { ...usage, cacheRead: na } },
    { durationMs: na },
  ] as const) {
    const records = [record({ stages: [step('execution', 'pass', fields)] })]
    const c = armCost(records)
    assert.equal(c.reason, 'incomplete')
    assert.equal(c.tokensPerProven, null)
    assert.equal(
      buildReport({ records, legacy: [], incompatible: [] }).series[0]?.economy,
      'not-claimable',
    )
  }
  assert.equal(sumMetric([na]), null)
  assert.equal(sumMetric([]), null)
  assert.equal(
    armCost([record({ stages: [step('execution', 'pass', { durationMs: na })] })]).medianMs,
    null,
  )
})

test('an abandoned operator cannot be credited by a positive judgement', () => {
  const c = armCost([record({ verdict: 'abandoned', proven: false }), judge()])
  assert.equal(c.abandoned, 1)
  assert.equal(c.proven, 0)
  assert.equal(c.reason, 'no-successes')
  assert.equal(c.tokensPerProven, null)
})
test('preparation cannot supply a missing operator stage', () => {
  const output = attribute([
    record({ role: 'preparation', agent: 'prep', stages: [step('interpretation')] }),
    record({ stages: [step('planning', 'fail')] }),
  ])
  assert.ok(output.uncertain.includes('earlier-stage-unobserved'))
})

test('stage owners cannot exchange operator and judge measurements', () => {
  for (const entry of [
    record({ stages: [step('judge-decision')] }),
    judge({ stages: [step('execution')] }),
    record({ role: 'preparation', stages: [step('judge-material')] }),
  ]) {
    assert.throws(() => parseRecord(entry), /Stage outside role/)
  }
})

test('directs isolated judge divergences to the material or criteria without claiming certainty', () => {
  for (const stage of judgeStages) {
    const decision = judge({
      stages: judgeStages.map((name) => step(name, name === stage ? 'fail' : 'pass')),
    })
    const records = [record(), decision]
    const version = buildReport({ records, legacy: [], incompatible: [] }).series[0]?.versions[0]
    assert.ok(version)
    assert.equal(version.components.find((c) => c.stage === stage)?.uncertain, 1)
    assert.equal(
      version.action,
      stage === 'judge-material' ? 'review-judge-material' : 'review-judge-criteria',
    )
    const partial = buildReport({
      records: [record({ stages: [step('report')] }), decision],
      legacy: [],
      incompatible: [],
    })
    assert.equal(partial.series[0]?.versions[0]?.action, 'reduce-uncertainty')
  }
})
