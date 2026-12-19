import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { runMissions } from '../../scripts/observatory/missions/cli.js'
import { buildReport, recommend } from '../../scripts/observatory/missions/compare.js'
import { classify, missionDetails } from '../../scripts/observatory/missions/details.js'
import type { Store } from '../../scripts/observatory/missions/ledger.js'
import type {
  MissionRecord,
  MissionReport,
  Stage,
  StageRecord,
  StageResult,
  Usage,
} from '../../scripts/observatory/missions/types.js'
import { stages } from '../../scripts/observatory/missions/types.js'
import { renderMissions } from '../../scripts/observatory/missions/view.js'

const usage: Usage = { input: 10, output: 5, cacheRead: 3, cacheWrite: 2 }
const operatorStages = stages.slice(0, 5)
const judgeStages = stages.slice(5)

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
    arm: 'A',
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

const failed: Partial<MissionRecord> = { verdict: 'incorrect', proven: false }

function store(records: MissionRecord[]): Store {
  return { records, legacy: [], incompatible: [] }
}

/** Three versions of one series: A passes, B regresses and C recovers. */
function arms(): MissionRecord[] {
  return [
    record(),
    record({ arm: 'B', sha: 'bbb2222', date: '2026-12-19', ...failed }),
    record({ arm: 'C', sha: 'ccc3333', date: '2026-12-20' }),
  ]
}

function versionsOf(report: MissionReport, index = 0) {
  return report.series[index]?.versions ?? []
}

test('default calls keep the adjacent comparison and add no reference', () => {
  const report = buildReport(store(arms()))
  assert.deepEqual(buildReport(store(arms()), undefined), report)
  assert.equal('reference' in report, false)
  const [a, b, c] = versionsOf(report)
  assert.deepEqual(a?.comparison, {
    mode: 'adjacent',
    reference: null,
    baseline: null,
    status: 'first',
  })
  assert.equal(b?.comparison?.baseline, 'A · qa-intelligence@abc1234')
  assert.deepEqual(b?.regressions, ['mission-1'])
  assert.deepEqual(c?.gains, ['mission-1'])
  assert.equal(c?.details?.[0]?.change, 'gain')
  assert.equal(a?.details?.[0]?.change, 'not-compared')
})

test('an explicit reference arm compares every version with that arm only', () => {
  const report = buildReport(store(arms()), 'A')
  assert.equal(report.reference, 'A')
  const [a, b, c] = versionsOf(report)
  assert.equal(a?.comparison?.status, 'baseline')
  assert.deepEqual(a?.regressions, [])
  assert.deepEqual(b?.regressions, ['mission-1'])
  assert.equal(b?.details?.[0]?.change, 'loss')
  assert.deepEqual(c?.comparison, {
    mode: 'reference',
    reference: 'A',
    baseline: 'A · qa-intelligence@abc1234',
    status: 'compared',
  })
  assert.deepEqual(c?.gains, [])
  assert.equal(c?.details?.[0]?.change, 'unchanged')
  const html = renderMissions(report)
  assert.match(html, /Comparação explícita com o braço A/)
  assert.match(html, /Versão de referência pedida/)
})

test('an absent reference never falls back to the adjacent version', () => {
  const report = buildReport(store(arms()), 'Z')
  for (const version of versionsOf(report)) {
    assert.equal(version.comparison?.status, 'absent')
    assert.equal(version.comparison?.baseline, null)
    assert.deepEqual(version.regressions, [])
    assert.deepEqual(version.gains, [])
    assert.equal(version.action, 'resolve-reference')
    assert.equal(version.details?.[0]?.change, 'not-compared')
  }
  const html = renderMissions(report)
  assert.match(html, /não existe nesta série; nenhuma comparação foi feita/)
  assert.match(html, /Indicar um braço de referência presente e único/)
})

test('a reference arm repeated across versions is ambiguous and blocks the comparison', () => {
  const records = [...arms(), record({ sha: 'aaa9999', date: '2026-12-21', ...failed })]
  const report = buildReport(store(records), 'A')
  const versions = versionsOf(report)
  assert.equal(versions.length, 4)
  for (const version of versions) {
    assert.equal(version.comparison?.status, 'ambiguous')
    assert.deepEqual(version.regressions, [])
    assert.equal(version.action, 'resolve-reference')
  }
  assert.match(renderMissions(report), /aparece em mais de uma versão desta série/)
})

test('a reference never crosses series with another client or observed effort', () => {
  const records = [
    ...arms(),
    record({ arm: 'B', client: 'client-b', ...failed }),
    record({ arm: 'B', effort: { requested: 'high', observed: 'low' }, ...failed }),
  ]
  const report = buildReport(store(records), 'A')
  assert.equal(report.series.length, 3)
  const isolated = report.series.filter((item) => item.versions.length === 1)
  assert.equal(isolated.length, 2)
  for (const series of isolated) {
    assert.equal(series.versions[0]?.comparison?.status, 'absent')
    assert.deepEqual(series.versions[0]?.regressions, [])
  }
})

test('measurement gaps are still reported before a blocked reference', () => {
  const lost = step('execution', 'pass', { usage: { ...usage, output: 'not-measured' } })
  const report = buildReport(store([record({ stages: [lost] })]), 'Z')
  assert.equal(versionsOf(report)[0]?.action, 'complete-measurements')
  const base = versionsOf(buildReport(store([record()])))[0]
  assert.ok(base)
  const { comparison: _omitted, details: _none, ...legacy } = base
  assert.equal(recommend(legacy), 'keep-monitoring')
})

test('details expose the first divergence, failures, proof and earlier attempts', () => {
  const divergent = step('execution', 'fail', {
    objective: 'total equals 10',
    action: 'submit order',
    proof: 'proof/execution.png',
    failures: ['Critical: total 12', 'label overlaps'],
  })
  const stagesWithFailure = operatorStages.map((name) =>
    name === 'execution' ? divergent : step(name),
  )
  const records = [
    record({ ...failed }),
    record({ attempt: 2, ...failed, stages: stagesWithFailure }),
    record({ attempt: 2, agent: 'prep', role: 'preparation', stages: [step('planning')] }),
  ]
  const [detail] = missionDetails(records, null)
  assert.deepEqual(detail, {
    mission: 'mission-1',
    family: 'family-1',
    configuration: 'default',
    product: 'product-x',
    delivery: '03',
    client: 'client-a',
    skill: 'qa-intelligence',
    sha: 'abc1234',
    arm: 'A',
    effort: { requested: 'high', observed: 'not-measured' },
    decision: 'not-proven',
    divergence: 'execution',
    expected: 'total equals 10',
    action: 'submit order',
    observed: ['Critical: total 12', 'label overlaps'],
    proof: 'proof/execution.png',
    failures: ['Critical: total 12', 'label overlaps'],
    critical: ['Critical: total 12'],
    attempts: [
      { attempt: 1, verdicts: ['operator: incorrect'], tokens: 100, durationMs: 500 },
      {
        attempt: 2,
        verdicts: ['operator: incorrect', 'preparation: correct'],
        tokens: 100,
        durationMs: 500,
      },
    ],
    change: 'not-compared',
  })
  const html = renderMissions(buildReport(store(records)))
  assert.match(html, /Tentativa 1: operator: incorrect · 100 tokens da operação · 500 ms/)
  assert.match(html, /<code>proof\/execution.png<\/code>/)
  assert.match(html, /Primeira divergência<\/dt><dd>Execução/)
})

test('details keep missing measurements and decisions explicit', () => {
  const na = step('execution', 'pass', { usage: { ...usage, input: 'not-applicable' } })
  const gap = step('report', 'pass', { durationMs: 'not-measured' })
  const judge = record({
    agent: 'judge-1',
    role: 'judge',
    verdict: 'not-measured',
    proven: false,
    stages: judgeStages.map((name) => step(name)),
  })
  const records = [
    record({ stages: [na, gap] }),
    judge,
    record({ mission: 'mission-2', verdict: 'abandoned', proven: false }),
    record({ mission: 'mission-3', family: 'family-1' }),
    record({
      mission: 'mission-5',
      stages: [step('report', 'not-measured', { proof: null })],
      verdict: 'not-measured',
      proven: false,
    }),
    record({ mission: 'mission-4', stages: [step('report', 'fail', { proof: null })] }),
  ]
  const details = missionDetails(records, null)
  assert.deepEqual(
    details.map((item) => item.decision),
    ['unknown', 'abandoned', 'proven', 'proven', 'unknown'],
  )
  assert.deepEqual(details[0]?.attempts[0], {
    attempt: 1,
    verdicts: ['operator: correct', 'judge: not-measured'],
    tokens: null,
    durationMs: null,
  })
  assert.equal(details[1]?.proof, null)
  assert.equal(details[1]?.expected, null)
  assert.equal(details[2]?.divergence, null)
  assert.equal(details[2]?.expected, 'synthetic objective')
  assert.equal(details[2]?.proof, 'proof/report')
  assert.deepEqual(details[2]?.critical, [])
  assert.equal(details[3]?.proof, null)
  const html = renderMissions(buildReport(store(records)))
  assert.match(html, /Indefinida: veredito ausente/)
  assert.match(html, /Esperado<\/dt><dd>não registrado/)
  assert.match(html, /Prova<\/dt><dd>ausente/)
  assert.match(html, /não medido tokens da operação · não medido ms/)
  assert.match(html, /Falhas<\/dt><dd>nenhuma/)
})

test('classifies gains and losses only when both sides are known', () => {
  assert.equal(classify(true, false, true), 'loss')
  assert.equal(classify(false, true, true), 'gain')
  assert.equal(classify(true, true, true), 'unchanged')
  assert.equal(classify(undefined, true, true), 'not-compared')
  assert.equal(classify(null, true, true), 'not-compared')
  assert.equal(classify(true, null, true), 'not-compared')
  assert.equal(classify(true, false, false), 'not-compared')
  const added = missionDetails([record({ mission: 'new' })], [record()])
  assert.equal(added[0]?.change, 'not-compared')
})

test('the area view navigates by series and family without averaging', () => {
  const records = [
    record(),
    record({ mission: 'mission-2', family: 'family-0', product: 'product-x' }),
  ]
  const html = renderMissions(buildReport(store(records)))
  assert.match(html, /<nav aria-label="Navegação"><a href="#series-0">Série 1/)
  assert.match(html, /<a href="#area-0">Área family-0<\/a><a href="#area-1">Área family-1/)
  assert.match(html, /<section id="area-1" class="area"><h2>Área · family-1/)
  assert.match(html, /Esforço<\/dt><dd>pedido high · observado not-measured/)
  assert.match(html, /Skill e SHA<\/dt><dd>qa-intelligence@abc1234/)
  assert.doesNotMatch(html, /[Mm]édia/)
})

test('old reports without comparison or details still render', () => {
  const base = versionsOf(buildReport(store([record()])))[0]
  assert.ok(base)
  const { comparison: _omitted, details: _none, ...old } = base
  const html = renderMissions({
    series: [{ protocol: 'p', client: 'c', tasks: [], economy: 'claimable', versions: [old] }],
    legacy: [],
    incompatible: [],
  })
  assert.doesNotMatch(html, /class="comparison"/)
  assert.doesNotMatch(html, /class="area"/)
  assert.doesNotMatch(renderMissions({ series: [], legacy: [], incompatible: [] }), /<nav/)
})

test('escapes adverse record text and the requested arm in every new view', () => {
  const hostile = '"><script>alert(1)</script><img src=x onerror=alert(2)>'
  const attack = step('execution', 'fail', {
    objective: hostile,
    action: hostile,
    proof: hostile,
    failures: ['critical ' + hostile],
  })
  const records = [
    record({
      protocol: hostile,
      family: hostile,
      mission: hostile,
      product: hostile,
      delivery: hostile,
      client: hostile,
      configuration: hostile,
      package: hostile,
      sha: hostile,
      arm: hostile,
      effort: { requested: hostile, observed: hostile },
      stages: [attack],
      ...failed,
    }),
  ]
  for (const reference of [undefined, hostile]) {
    const html = renderMissions(buildReport(store(records), reference))
    assert.ok(!html.includes('<script>alert'))
    assert.ok(!html.includes('<img'))
    assert.ok(!html.includes('onerror=alert(2)>'))
    assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
    assert.match(html, /id="area-0"/)
  }
})

test('the measure command accepts an optional reference arm for report and dashboard', () => {
  const root = mkdtempSync(join(tmpdir(), 'missions-area-'))
  try {
    writeFileSync(join(root, 'records.json'), JSON.stringify(arms()))
    runMissions(root, ['import', 'records.json'])
    const report = runMissions(root, ['report', ' A '])
    assert.ok(typeof report === 'object' && report !== null && 'reference' in report)
    assert.equal(report.reference, 'A')
    const plain = runMissions(root, ['report'])
    assert.ok(typeof plain === 'object' && plain !== null && !('reference' in plain))
    const panel = runMissions(root, ['dashboard', 'Z'])
    assert.ok(typeof panel === 'object' && panel !== null && 'file' in panel)
    assert.equal(typeof panel.file, 'string')
    const file = join(root, 'artifacts', 'observatory', 'missions.html')
    assert.match(readFileSync(file, 'utf8'), /Comparação explícita com o braço Z/)
    runMissions(root, ['dashboard'])
    assert.doesNotMatch(readFileSync(file, 'utf8'), /Comparação explícita/)
    const invalid = [['report', '  '], ['dashboard', ''], ['report', 'A', 'B'], []]
    for (const args of invalid) {
      assert.throws(() => runMissions(root, args), /report \[arm\] or dashboard \[arm\]/)
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a failed preparation retains its evidence without assigning an operator failure', () => {
  const records = [
    record({
      role: 'preparation',
      agent: 'prep',
      verdict: 'technical-failure',
      proven: false,
      stages: [step('execution', 'technical-failure', { action: 'client offline' })],
    }),
  ]
  const [detail] = missionDetails(records, null)
  assert.equal(detail?.proof, 'proof/execution')
  assert.equal(detail?.divergence, null)
  assert.equal(detail?.decision, 'unknown')
  const html = renderMissions(buildReport(store(records)))
  assert.match(html, /Bloqueio técnico no preparo/u)
  assert.match(html, /client offline/u)
})
