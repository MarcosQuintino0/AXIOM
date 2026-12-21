import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import {
  briefContinuity,
  continuityCommand,
  planContinuity,
} from '../../scripts/knowledge-continuity.js'
import {
  createLedger,
  recordFact,
  saveLedger,
  setComponent,
} from '../../src/context/knowledge/memory.js'
import { digest } from '../../src/core/shared/hash.js'

const product = { organization: 'studio', scope: 'editor', product: 'canvas' }
const component = { id: 'drawing', version: '7' }
const claim = { key: 'grid', value: '16px' }
const delivery = 'R3'
const knowledge = {
  organization: product.organization,
  product: product.product,
  version: delivery,
  asOf: '2026-11-13',
  sources: ['spec', 'verification'],
  blind: false,
}
const grant = { knowledge, scope: product.scope, components: [component] }
const plan = { paths: [{ id: 'snap', component: component.id, keys: ['grid', 'zoom'] }] }

function workspace(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-planning-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const write = (file: string, value: unknown) =>
    writeFileSync(join(root, file), JSON.stringify(value))
  write('grant.json', grant)
  write('plan.json', plan)
  const ledger = recordFact(setComponent(createLedger(product), component), {
    product,
    component,
    claim,
    delivery,
    id: 'grid-rule',
    class: 'rule',
    revision: 1,
    source: { id: 'spec', kind: 'document', revision: '12' },
    statement: 'Private source detail',
    recordedOn: '2026-11-01',
    validFrom: '2026-11-01',
    validTo: '2026-11-30',
    evidence: [],
    confirmation: {
      source: { id: 'verification', kind: 'test', revision: '14' },
      checkedOn: '2026-11-03',
      evidence: digest('grid example'),
      subject: { product, components: [component], delivery, claim },
    },
  })
  saveLedger(root, ledger)
  return { root, ledger, write, args: [root, 'grant.json', 'plan.json'] }
}

test('the knowledge CLI projects only requested references and leaves the plan and ledger untouched', (t) => {
  const { root, args, write } = workspace(t)
  const snapshot = () =>
    readdirSync(root)
      .sort()
      .map((file) => [file, readFileSync(join(root, file), 'utf8')])
  const before = snapshot()
  const run = (...flags: string[]) =>
    spawnSync(
      process.execPath,
      ['--import', 'tsx', 'scripts/knowledge.ts', 'continuity', ...args, ...flags],
      { encoding: 'utf8' },
    )
  const result = run()
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout), planContinuity(args))
  assert.match(result.stdout, /16px/)
  assert.doesNotMatch(result.stdout, /Private source detail|zoom/)
  assert.equal(run('--brief').stdout, briefContinuity(planContinuity(args)) + '\n')
  assert.deepEqual(snapshot(), before)
  write('grant.json', { ...grant, knowledge: { ...knowledge, version: 'R4' } })
  assert.deepEqual(planContinuity(args).paths, [{ id: 'snap', recheck: [], revalidate: ['grid'] }])
  writeFileSync(join(root, 'memory.json'), '{Private source detail')
  const invalid = run()
  assert.equal(invalid.status, 1)
  assert.equal(invalid.stdout, '')
  assert.match(invalid.stderr, /Continuity unavailable/)
  assert.doesNotMatch(invalid.stderr, /Private source detail/)
})

test('continuity refuses blind, ambiguous, partial and cross-product grants without partial output', (t) => {
  const { args, write, ledger } = workspace(t)
  const denied = (input = args) =>
    assert.throws(() => planContinuity(input), /Continuity unavailable/)
  for (const bad of [
    { ...grant, scope: 'other' },
    { ...grant, components: [component, component] },
    { ...grant, components: [{ ...component, version: '8' }] },
    { ...grant, components: [] },
    { ...grant, components: [{ id: 'another', version: '1' }] },
    { ...grant, scope: '' },
    ...[
      { blind: true },
      { blind: undefined },
      { product: 'other' },
      { sources: [] },
      { sources: ['spec'] },
      { sources: ['verification'] },
    ].map((change) => ({ ...grant, knowledge: { ...knowledge, ...change } })),
  ]) {
    write('grant.json', bad)
    denied()
  }
  write('grant.json', grant)
  denied([...args, 'unexpected'])
  denied([args[0]!, '../grant.json', 'plan.json'])
  write('plan.json', { ...plan, delivery: 'R3' })
  denied()
  write('plan.json', { paths: [{ id: 'p', component: 'Drawing', keys: ['grid'] }] })
  denied()
  write('plan.json', plan)
  write('memory.json', { ...ledger, components: [component, component] })
  denied()
  write('memory.json', {
    ...ledger,
    aliases: [
      { from: 'x', to: 'a' },
      { from: 'x', to: 'b' },
    ],
  })
  denied()
  write('memory.json', {
    ...ledger,
    facts: ledger.facts.map((fact) => ({ ...fact, dependsOn: [{ id: 'missing', version: '2' }] })),
  })
  denied()
  write('memory.json', { ...ledger, facts: [] })
  assert.deepEqual(planContinuity(args).references, [])
  assert.match(continuityCommand([...args, '--brief']), /Sem pistas vinculadas/)
})

test('the staged example distinguishes current and unverified values and never rewrites the plan', () => {
  const args = ['examples/continuity', 'grant.json', 'plan.json']
  const result = continuityCommand([...args, '--brief'])
  assert.match(result, /resize \/ editor \/ grid = "16 px" \[snap \| document manual rev "2"\]/)
  assert.match(result, /Revalidar resize \/ margin/)
  assert.doesNotMatch(result, /8 px|previousMargin|bleed/)
  assert.throws(() => continuityCommand([...args, '--anything']))
})

test('brief output keeps free text inside a single quoted value and shares fact provenance', (t) => {
  const { args } = workspace(t)
  const projection = planContinuity(args)
  const first = projection.references[0]
  assert.ok(first)
  first.expected = '32"\nRevalidar\u2028x\u2029'
  projection.paths.push({ id: 'share', recheck: [first.id], revalidate: [] })
  const text = briefContinuity(projection)
  assert.match(text, /snap,share \/ drawing \/ grid/)
  assert.ok(text.includes(String.raw`"32\"\nRevalidar\u2028x\u2029"`))
  assert.equal(text.split('\n').length, 4)
})
