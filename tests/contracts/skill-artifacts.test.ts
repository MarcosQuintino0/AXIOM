import assert from 'node:assert/strict'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { Ajv } from 'ajv'

import { loadCatalog } from '../../scripts/observatory/catalog.js'
import { contractFile } from '../../scripts/observatory/validation.js'
import { skillFolder } from '../../scripts/skill-sources.js'
import { cost } from '../../src/modules/metrics.js'
import { account } from '../../src/modules/planning.js'
import { present, record, runFixture, stringValue } from '../support/fixtures.js'

const root = fileURLToPath(new URL('../../', import.meta.url))
const catalog = loadCatalog(root)

function behavior(skill: string) {
  const profile = present(catalog.find((entry) => entry.name === skill))
  const item = present(profile.cases.find((entry) => entry.kind === 'behavior'))
  return { input: record(item.input), output: record(item.output) }
}

function validator(skill: string, side: 'input' | 'output') {
  const schema = contractFile(join(skillFolder(root, skill), 'contracts', side + '.schema.json'))
  return new Ajv({ strict: true, ownProperties: true }).compile(schema)
}

test('routing cases use distinct prompts without embedding answers in the request or supplying a behavior payload', () => {
  const seen = new Set<string>()
  for (const { cases } of catalog) {
    for (const item of cases) {
      if (item.kind === 'behavior') continue
      const prompt = item.request.trim().toLowerCase().replace(/\s+/g, ' ')
      assert.ok(!seen.has(prompt), item.id)
      assert.ok(!prompt.includes(item.expectedSkill), item.id)
      assert.equal(item.input, undefined, item.id)
      assert.equal(item.output, undefined, item.id)
      seen.add(prompt)
    }
  }
})

test('the internal skills distinguish design, gate interpretation and behavioral evaluation from execution requests', () => {
  const routes = new Map([
    ['qa-arquitetura', 'qa-impacto'],
    ['qa-qualidade', 'qa-desenvolver'],
    ['qa-avaliar-skill', 'qa-qualidade'],
  ])
  for (const [name, destination] of routes) {
    const { cases } = present(catalog.find((entry) => entry.name === name))
    assert.ok(cases.some((item) => item.kind === 'activation' && item.expectedSkill === name))
    assert.ok(cases.some((item) => item.kind === 'handoff' && item.expectedSkill === destination))
  }
})

test('skill contracts reject misspellings and incompatible values without mutating fixture data', () => {
  for (const { name, cases } of catalog) {
    for (const side of ['input', 'output'] as const) {
      const validate = validator(name, side)
      for (const entry of cases.filter((item) => item.kind === 'behavior')) {
        const example = record(entry[side])
        const original = structuredClone(example)
        const label = name + '/' + entry.id + '/' + side
        assert.ok(validate(example), label)
        assert.equal(validate({ ...example, unexpectedField: true }), false, label)
        for (const key of Object.keys(example)) {
          assert.equal(validate({ ...example, [key]: {} }), false, label + '.' + key)
        }
        assert.deepEqual(example, original)
      }
    }
  }
})

test('incomplete evidence cannot become an approval, a local issue or a quantified improvement', () => {
  const invalidConclusions: [string, Record<string, unknown>][] = [
    ['qa-qualidade', { decision: 'passed' }],
    ['qa-desenvolver', { ready: true }],
    ['qa-reportar', { created: true }],
    ['qa-avaliar-skill', { decision: 'gain' }],
    ['qa-avaliar-skill', { changePp: 30 }],
    ['qa-release-notes', { status: 'published' }],
    ['qa-investigar', { status: 'confirmed' }],
    ['qa-evoluir', { status: 'promoted' }],
  ]
  for (const [name, patch] of invalidConclusions) {
    const { output } = behavior(name)
    const validate = validator(name, 'output')
    assert.ok(validate(output), name)
    assert.equal(validate({ ...output, ...patch }), false, name)
  }
})

test('the metrics example agrees with the session ledger, including repeated samples and unpriced tokens', () => {
  const { input, output } = behavior('qa-metricas')
  const context = runFixture({ mission: { environment: 'lab', authorized: true } })
  const sample = {
    agent: stringValue(input.agent),
    input: Number(input.input),
    cached: Number(input.cached),
    output: Number(input.output),
  }
  assert.equal(input.hasPricing, false)
  account(context, sample)
  account(context, sample)
  const result = cost(context)
  const { fresh, cached, total } = present(result.tokens)
  assert.deepEqual({ fresh, cached, total, cost: result.amount }, output)
})

test('a passed quality decision requires actual evidence even without outstanding items', () => {
  const validate = validator('qa-qualidade', 'output')
  const decision = { ...behavior('qa-qualidade').output, decision: 'passed', missing: [] }
  assert.equal(validate({ ...decision, evidence: [] }), false)
  assert.equal(validate({ ...decision, evidence: ['CI run 42 passed'] }), true)
})

test('review output uses a bare finding identifier and textual reproduction', () => {
  const validate = validator('qa-revisar', 'output')
  const { output } = behavior('qa-revisar')
  for (const finding of ['F1', 'F12', 'F1024']) assert.ok(validate({ ...output, finding }))
  for (const finding of ['F1: description', 'F1 ', ' F1', 'F0', 'F01', 'F1\n', 'F1/F2'])
    assert.equal(validate({ ...output, finding }), false, finding)
  assert.equal(validate({ ...output, reproduction: { session: 'other' } }), false)
})
