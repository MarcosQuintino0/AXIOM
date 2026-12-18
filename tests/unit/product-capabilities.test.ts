import assert from 'node:assert/strict'
import test from 'node:test'

import { routeRequest } from '../../src/cli/product/route.js'
import { capabilityOf, describePlan } from '../../src/modules/product/capabilities.js'

const routed = [
  'qa-impacto',
  'qa-planejar',
  'qa-investigar',
  'qa-comparar',
  'qa-retestar',
  'qa-regressao',
  'qa-automatizar',
  'qa-revisar',
]

test('each routed skill declares inputs, outputs, area, sources, operations, cost and dependencies', () => {
  for (const skill of routed) {
    const capability = capabilityOf(skill)
    assert.ok(capability, skill)
    assert.ok(capability.input && capability.output && capability.sources.length, skill)
    assert.ok(capability.operations.includes('read-mission'), skill)
    assert.ok(['low', 'medium', 'high'].includes(capability.cost), skill)
    for (const dependency of capability.dependsOn) assert.ok(capabilityOf(dependency), skill)
  }
})

test('ticket analysis plans without test operations', () => {
  const route = routeRequest('analise o chamado')
  assert.deepEqual(route.skills, ['qa-planejar'])
  assert.equal(route.execute, false)
  assert.equal(route.clarify, false)
  const plan = describePlan(route.skills, route.execute)
  assert.equal(plan.mode, 'analysis')
  assert.equal(plan.grantsAccess, false)
  assert.ok(plan.steps.every((step) => !JSON.stringify(step).includes('run-lab-tests')))
})

test('explicit execution prepares a plan without granting access', () => {
  const route = routeRequest('procure bugs e execute os testes')
  assert.deepEqual(route.skills, ['qa-investigar'])
  assert.equal(route.execute, true)
  const plan = describePlan(route.skills, route.execute)
  assert.equal(plan.mode, 'execution')
  assert.equal(plan.grantsAccess, false)
  assert.match(JSON.stringify(plan.steps), /run-lab-tests/)
})

test('a bug search without an execution request stays in analysis', () => {
  const route = routeRequest('procure bugs')
  const plan = describePlan(route.skills, route.execute)
  assert.equal(plan.mode, 'analysis')
  assert.ok(!JSON.stringify(plan).includes('run-lab-tests'))
})

test('a vague request needs clarification', () => {
  assert.equal(routeRequest('olhe esse chamado').clarify, true)
  assert.equal(routeRequest('o chamado fala em analisar o requisito').clarify, true)
})

test('analysis-only capabilities cannot prepare execution', () => {
  assert.equal(describePlan(['qa-planejar'], true).mode, 'analysis')
})
