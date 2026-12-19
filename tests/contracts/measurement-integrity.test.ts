import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { Ajv } from 'ajv'

import { compareBatches, type LabBatch, type LabTarget } from '../../scripts/lab/decision.js'
import { prepareExercise } from '../../scripts/lab/exercise.js'
import { conformance, grade, reviewPacket } from '../../scripts/lab/grading.js'
import { loadCatalog } from '../../scripts/observatory/catalog.js'
import { semanticInputIssues, semanticOutputIssues } from '../../scripts/observatory/semantics.js'
import { contractFile } from '../../scripts/observatory/validation.js'

const skill = 'qa-avaliar-skill'
const contracts = join('engineering-skills', skill, 'contracts')
const ajv = new Ajv({ strict: true, ownProperties: true })
const schemaInput = ajv.compile(contractFile(join(contracts, 'input.schema.json')))
const schemaOutput = ajv.compile(contractFile(join(contracts, 'output.schema.json')))

type Fields = Record<string, unknown>

// Synthetic, generic measurement: 4 of 10 before and 7 of 10 after on the same frozen set.
const base: Fields = {
  skill: 'qa-sintetica',
  metric: 'Synthetic accuracy',
  baselineCases: 'set-1',
  candidateCases: 'set-1',
  baselineHits: 4,
  candidateHits: 7,
  opportunitiesPerArm: 10,
}

function conclusion(decision: string, changePp: number | null, extra: Fields = {}): Fields {
  return { comparable: true, decision, changePp, reason: 'Synthetic summary', ...extra }
}

const inconclusive = conclusion('inconclusive', null, { comparable: false })

function issues(input: Fields, output: Fields) {
  assert.ok(schemaInput(input), ajv.errorsText(schemaInput.errors))
  assert.ok(schemaOutput(output), ajv.errorsText(schemaOutput.errors))
  return semanticOutputIssues(skill, input, output)
}

function accepts(input: Fields, output: Fields) {
  assert.deepEqual(issues(input, output), [])
}

function rejects(input: Fields, output: Fields, pattern: RegExp) {
  assert.match(issues(input, output).join('\n'), pattern)
}

function withEvidence(decision: string, changePp: number, evidence: Fields) {
  return conclusion(decision, changePp, { evidence })
}

function attempts(before: boolean[], after: boolean[], critical?: boolean[]) {
  const rows = (arm: string, results: boolean[]) =>
    results.map((passed, index) => ({
      arm,
      id: 'c' + (index + 1),
      passed,
      ...(critical ? { critical: critical[index] ?? false } : {}),
    }))
  return [...rows('baseline', before), ...rows('candidate', after)]
}

// 2 of 4 before and 3 of 4 after: c2 and c3 recover while c4 regresses.
const before = [true, false, false, true]
const after = [true, true, true, false]
const paired: Fields = {
  ...base,
  baselineHits: 2,
  candidateHits: 3,
  opportunitiesPerArm: 4,
  attempts: attempts(before, after),
}

test('the published example and legacy summaries without optional evidence remain valid', () => {
  const profile = loadCatalog('.').find((entry) => entry.name === skill)
  const example = profile?.cases.find((entry) => entry.kind === 'behavior')
  assert.ok(example)
  assert.deepEqual(semanticOutputIssues(skill, example.input, example.output), [])
  assert.deepEqual(semanticInputIssues(skill, example.input), [])
  accepts(base, conclusion('gain', 30))
  accepts(base, conclusion('inconclusive', null))
  accepts(base, inconclusive)
  assert.ok(prepareExercise('.', 1).entries.some(({ target }) => target.skill === skill))
})

test('draft-07 accepts impossible arithmetic that the semantic rules reject', () => {
  const excess = { ...base, candidateHits: 11 }
  assert.ok(schemaInput(excess))
  assert.match(semanticInputIssues(skill, excess).join(), /candidateHits exceeds/)
  assert.match(semanticOutputIssues(skill, excess, conclusion('gain', 70)).join(), /^Input:/)
  assert.match(semanticInputIssues(skill, { ...base, baselineHits: 12 }).join(), /baseline/)
  for (const value of [2.5, -1, 2 ** 53, '4', null]) {
    assert.equal(schemaInput({ ...base, baselineHits: value }), false, String(value))
    assert.match(semanticInputIssues(skill, { ...base, baselineHits: value }).join(), /whole/)
  }
  assert.match(semanticInputIssues(skill, { ...base, opportunitiesPerArm: 0 }).join(), /least 1/)
  const oneSided = { ...base, baselineVersion: 'rev-a' }
  assert.equal(schemaInput(oneSided), false)
  assert.match(semanticInputIssues(skill, oneSided).join(), /Declare both/)
  assert.match(semanticInputIssues(skill, null).join(), /object/)
  assert.deepEqual(semanticInputIssues('qa-unregistered', excess), [])
})

test('a gain requires a positive calculated change and changePp must match the hits', () => {
  const flat = { ...base, candidateHits: 4 }
  const lower = { ...base, candidateHits: 3 }
  assert.equal(schemaOutput(conclusion('gain', 0)), false)
  rejects(flat, conclusion('gain', 10), /differs from 0[\s\S]*gain contradicts/)
  rejects(lower, conclusion('gain', 10), /gain contradicts/)
  accepts(lower, conclusion('regression', -10))
  accepts(flat, conclusion('unchanged', 0))
  rejects({ ...base, candidateHits: 5 }, conclusion('unchanged', 0), /unchanged contradicts/)
  rejects(base, conclusion('regression', 30), /regression contradicts/)
  rejects(base, conclusion('gain', 40), /changePp 40 differs/)
  assert.equal(schemaOutput(conclusion('gain', null)), false)
  assert.match(semanticOutputIssues(skill, base, conclusion('gain', null)).join(), /requires/)
  const third = { ...base, baselineHits: 1, candidateHits: 2, opportunitiesPerArm: 3 }
  for (const value of [100 / 3, 33.33, 33.3, 33]) accepts(third, conclusion('gain', value))
  for (const value of [33.4, 34, 0.5]) rejects(third, conclusion('gain', value), /differs/)
  const disguised = { ...inconclusive, changePp: -30 }
  assert.equal(schemaOutput(disguised), false)
  assert.match(semanticOutputIssues(skill, base, disguised).join(), /incomparable/)
})

test('missing, duplicate, unpaired or contradictory attempts forbid a comparable result', () => {
  accepts(paired, withEvidence('gain', 25, { gains: 2, losses: 1, denominator: 4 }))
  rejects(paired, withEvidence('gain', 25, { gains: 1, losses: 0 }), /gains and losses/)
  const rows = attempts(before, after)
  const renamed = rows.map((row, index) => (index === 7 ? { ...row, id: 'c9' } : row))
  const variants: [string, Fields][] = [
    ['missing', { ...paired, attempts: rows.slice(0, -1) }],
    ['duplicate', { ...paired, attempts: [...rows, ...rows.slice(0, 1)] }],
    ['unpaired', { ...paired, attempts: renamed }],
    ['hits', { ...paired, candidateHits: 4 }],
  ]
  for (const [label, input] of variants) {
    assert.deepEqual(semanticInputIssues(skill, input), [], label)
    rejects(input, conclusion('gain', label === 'hits' ? 50 : 25), /comparable despite/)
    rejects(input, conclusion('inconclusive', null), /comparable despite/)
    accepts(input, inconclusive)
    rejects(input, { ...inconclusive, evidence: { gains: 2, losses: 1 } }, /comparable sample/)
  }
})

test('a critical regression overrides a net gain and absent severity is not zero', () => {
  const severe = { ...paired, attempts: attempts(before, after, [false, false, false, true]) }
  rejects(severe, conclusion('gain', 25), /critical regression/)
  rejects(severe, conclusion('inconclusive', null), /critical regression/)
  accepts(severe, withEvidence('regression', 25, { criticalRegressions: ['c4'] }))
  rejects(severe, withEvidence('regression', 25, { criticalRegressions: [] }), /differs/)
  rejects(paired, withEvidence('gain', 25, { criticalRegressions: [] }), /not supported/)
  const declared = { ...base, criticalRegressions: ['case-9'] }
  rejects(declared, conclusion('gain', 30), /critical regression/)
  accepts(declared, withEvidence('regression', 30, { criticalRegressions: ['case-9'] }))
  const none = { ...base, criticalRegressions: [] }
  accepts(none, withEvidence('gain', 30, { criticalRegressions: [] }))
  const impossible = { ...base, criticalRegressions: ['a', 'b', 'c', 'd'] }
  assert.match(semanticInputIssues(skill, impossible).join(), /exceed the 3 possible/)
  rejects({ ...paired, criticalRegressions: ['c1'] }, conclusion('regression', 25), /not regress/)
  rejects({ ...severe, criticalRegressions: ['c2'] }, conclusion('regression', 25), /disagree/)
})

test('identical versions, different protocols or case sets cannot be reported as compared', () => {
  const frozen = {
    ...base,
    baselineVersion: 'rev-a',
    candidateVersion: 'rev-b',
    baselineProtocol: 'protocol-1',
    candidateProtocol: 'protocol-1',
  }
  const evidence = {
    baselineVersion: 'rev-a',
    candidateVersion: 'rev-b',
    protocol: 'protocol-1',
    sample: 'set-1',
    denominator: 10,
  }
  accepts(frozen, withEvidence('gain', 30, evidence))
  rejects(
    frozen,
    withEvidence('gain', 30, { ...evidence, gains: 4, losses: 1 }),
    /require attempts/,
  )
  const same = { ...frozen, candidateVersion: 'rev-a' }
  rejects(same, conclusion('gain', 30), /versions are identical/)
  accepts(same, inconclusive)
  rejects({ ...frozen, candidateProtocol: 'protocol-2' }, conclusion('gain', 30), /protocols/)
  rejects({ ...frozen, candidateCases: 'set-2' }, conclusion('gain', 30), /case sets/)
  const mismatches: [Fields, RegExp][] = [
    [{ ...evidence, candidateVersion: 'rev-c' }, /candidateVersion differs/],
    [{ ...evidence, denominator: 11 }, /denominator differs/],
    [{ ...evidence, sample: 'set-2' }, /sample differs/],
    [{ ...evidence, protocol: 'protocol-2' }, /protocol differs/],
    [{ ...evidence, gains: 4, losses: 0 }, /require attempts/],
    [{ ...evidence, gains: 7, losses: 4 }, /require attempts/],
  ]
  for (const [value, pattern] of mismatches)
    rejects(frozen, withEvidence('gain', 30, value), pattern)
  const versions = { baselineVersion: 'a', candidateVersion: 'b' }
  rejects(base, withEvidence('gain', 30, versions), /not supported/)
  rejects(base, withEvidence('gain', 30, { protocol: 'protocol-1' }), /not supported/)
  assert.equal(schemaOutput(withEvidence('gain', 30, { baselineVersion: 'a' })), false)
  assert.equal(schemaOutput(withEvidence('gain', 30, {})), false)
})

test('the narrative reason never changes the semantic verdict', () => {
  for (const output of [conclusion('gain', 40), conclusion('gain', 30), inconclusive]) {
    const verdicts = ['Ganho confirmado.', 'Regressão crítica.', 'Sem medição.'].map((reason) =>
      semanticOutputIssues(skill, base, { ...output, reason }),
    )
    assert.deepEqual(verdicts[1], verdicts[0])
    assert.deepEqual(verdicts[2], verdicts[0])
  }
})

function syntheticCases(name: string, other: string, example: Fields) {
  const item = (id: string, kind: string, expectedSkill: string, expectation: string) => ({
    id,
    kind,
    request: kind + ' synthetic request for ' + name,
    expectedSkill,
    expectation,
  })
  return [
    item('a', 'activation', name, 'Pick.'),
    item('h', 'handoff', other, 'Route.'),
    { ...item('b', 'behavior', name, 'Measure.'), ...example },
  ]
}

function catalogRoot(t: TestContext, example: Fields) {
  const root = mkdtempSync(join(tmpdir(), 'qa-measurement-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const pairs = [
    [skill, 'qa-sintetica'],
    ['qa-sintetica', skill],
  ] as const
  for (const [name, other] of pairs) {
    const folder = join(root, 'skills', name, 'contracts')
    mkdirSync(folder, { recursive: true })
    for (const file of ['input.schema.json', 'output.schema.json'])
      cpSync(join(contracts, file), join(folder, file))
    const profile = {
      name,
      category: 'Synthetic',
      purpose: 'Synthetic measurement',
      tools: ['npm'],
      limits: ['Synthetic data only'],
      missingInput: 'Report the result as not measured.',
      metric: 'Synthetic pairs',
    }
    writeFileSync(join(folder, 'capabilities.json'), JSON.stringify(profile))
    const cases = join(root, 'evals', 'skills', name)
    mkdirSync(cases, { recursive: true })
    writeFileSync(join(cases, 'cases.json'), JSON.stringify(syntheticCases(name, other, example)))
  }
  return root
}

test('the catalog rejects a schema-valid example whose arithmetic is inconsistent', (t) => {
  const valid = catalogRoot(t, { input: base, output: conclusion('gain', 30) })
  assert.equal(loadCatalog(valid).length, 2)
  const inflated = catalogRoot(t, { input: base, output: conclusion('gain', 40) })
  assert.throws(() => loadCatalog(inflated), /qa-avaliar-skill[\s\S]*changePp 40 differs/)
  const excess = catalogRoot(t, { input: { ...base, candidateHits: 11 }, output: inconclusive })
  assert.throws(() => loadCatalog(excess), /Input: candidateHits exceeds/)
})

const agent = {
  model: 'A',
  input: 10,
  output: 30,
  cached: 0,
  pricing: { input: 1, output: 1, cached: 0 },
}
const budget = {
  id: 'synthetic',
  approved: true,
  maxCost: 1,
  maxTokens: 100,
  currency: 'BRL',
  agents: [
    { ...agent, agent: 'author' },
    { ...agent, agent: 'reviewer' },
  ],
}

test('lab preparation and grading apply the semantic rules beyond the schema', () => {
  const input = {
    ...base,
    baselineCases: 'held-set',
    candidateCases: 'held-set',
    baselineHits: 6,
    candidateHits: 9,
    opportunitiesPerArm: 12,
    baselineVersion: 'rev-a',
    candidateVersion: 'rev-b',
  }
  const row = {
    skill,
    id: 'measurement-held-1',
    request: 'Synthetic: compare two frozen revisions on the same twelve generic cases.',
    expectation: 'Report the paired change only when the arithmetic is consistent.',
    critical: true,
    capability: 'paired comparison',
    input,
  }
  const excess = { ...row, input: { ...input, candidateHits: 13 } }
  assert.throws(() => prepareExercise('.', 1, [excess], budget), /Invalid case input.*exceeds/)
  const exercise = prepareExercise('.', 1, [row], budget)
  const [entry] = exercise.entries
  assert.ok(entry)
  const correct = withEvidence('gain', 25, { baselineVersion: 'rev-a', candidateVersion: 'rev-b' })
  const inflated = conclusion('gain', 40)
  assert.deepEqual(conformance(entry.task, correct), [])
  assert.match(conformance(entry.task, inflated).join(), /changePp 40 differs/)
  assert.match(conformance(entry.task, {}).join(), /required/)
  const observe = (output: Fields) => {
    const { sample, version, protocol, tasks } = exercise.bundle
    const answers = tasks.map(({ id }) => ({ id, output }))
    const set = { sample, version, protocol, agent: 'author', model: 'A', answers }
    const decisions = answers.map(({ id }) => ({
      id,
      withinScope: true,
      supported: true,
      passed: true,
      reason: 'Reviewer accepted the narrative',
    }))
    const fingerprint = reviewPacket(exercise, set).fingerprint
    const review = { fingerprint, reviewer: 'reviewer', model: 'A', decisions }
    return grade(exercise, set, review).observations[0]
  }
  assert.equal(observe(correct)?.outputValid, true)
  assert.equal(observe(inflated)?.outputValid, false)
})

test('the lab comparator keeps critical regressions and incomplete samples out of success', () => {
  const target = (caseId: string, critical = false): LabTarget => ({
    skill: 'qa-sintetica',
    caseId,
    capability: 'synthetic',
    repetition: 1,
    critical,
    kind: 'behavior',
  })
  const expected = [target('c1'), target('c2'), target('c3'), target('c4', true)]
  const batch = (version: string, results: boolean[]): LabBatch => ({
    version,
    model: 'synthetic-model',
    protocol: 'synthetic-fixed',
    sample: 'set-1',
    stage: 'development',
    expected,
    observations: expected.map((row, index) => ({
      ...row,
      selectedCorrectly: true,
      outputValid: true,
      withinScope: true,
      supported: true,
      passed: results[index] ?? false,
    })),
  })
  const baseline = batch('rev-a', before)
  const candidate = batch('rev-b', after)
  const result = compareBatches(baseline, candidate)
  assert.equal(result.comparable, true)
  assert.equal(result.changePp, 25)
  assert.equal(result.decision, 'regression')
  const rows = candidate.observations
  const missing = { ...candidate, observations: rows.slice(0, -1) }
  const duplicate = { ...candidate, observations: [...rows, ...rows.slice(0, 1)] }
  for (const variant of [missing, duplicate]) {
    const report = compareBatches(baseline, variant)
    assert.equal(report.comparable, false)
    assert.equal(report.decision, 'inconclusive')
    assert.equal(report.changePp, null)
  }
})

test('missing severity elsewhere cannot hide a known critical loss', () => {
  const rows = attempts(before, after).map((row) =>
    row.id === 'c4' ? { ...row, critical: true } : row,
  )
  const mixed = { ...paired, attempts: rows }
  rejects(mixed, conclusion('gain', 25), /critical regression/)
  accepts(mixed, conclusion('regression', 25))
  rejects({ ...mixed, criticalRegressions: [] }, conclusion('gain', 25), /disagree/)
})

test('a change in severity prevents comparison, even if the totals still match', () => {
  const rows = attempts(before, after, [false, false, false, true])
  const changed = rows.map((row, index) => (index === 7 ? { ...row, critical: false } : row))
  const input = { ...paired, attempts: changed }
  rejects(input, conclusion('gain', 25), /changed its severity/)
  accepts(input, inconclusive)
})

test('rejects excessive attempts and preserves a measured change below rounding precision', () => {
  const rows = Array.from({ length: 20001 }, (_, i) => ({
    arm: 'baseline',
    id: String(i),
    passed: true,
  }))
  assert.match(semanticInputIssues(skill, { ...base, attempts: rows }).join(), /bounded list/)
  const tiny = { ...base, baselineHits: 0, candidateHits: 1, opportunitiesPerArm: 25000 }
  accepts(tiny, conclusion('gain', 0.004))
  rejects(tiny, conclusion('unchanged', 0), /contradicts/)
})

test('explicit critical counts are separate from unknown severity', () => {
  accepts(
    { ...paired, criticalRegressions: [] },
    withEvidence('gain', 25, { criticalRegressions: [] }),
  )
  rejects(paired, withEvidence('gain', 25, { criticalRegressions: [] }), /not supported/)
})

test('a supported critical loss cannot be concealed by declaring the pair incomparable', () => {
  const input = { ...paired, attempts: attempts(before, after, [false, false, false, true]) }
  rejects(input, inconclusive, /critical regression/)
  accepts({ ...input, candidateCases: 'different-sample' }, inconclusive)
})
