import assert from 'node:assert/strict'
import test from 'node:test'

import { executionGuidance } from '../../src/cli/execution-guidance.js'
import { critic } from '../../src/modules/coverage.js'
import { plan } from '../../src/modules/planning.js'
import { offerLead } from '../../src/modules/strategy.js'
import { field, present, runFixture } from '../support/fixtures.js'

const clue = (operation: string, line: number) => ({
  operation,
  file: 'cart.ts',
  line,
  try: 'Compare totals',
})
const result = { id: 'E1', status: 'passed', remainingRuns: 2 }

function session() {
  const context = runFixture({ mission: { environment: 'lab', authorized: true } })
  plan(context, {
    operations: ['cart', 'price'],
    risks: [{ title: 'Total', reason: 'Rounding', priority: 'high' }],
  })
  context.state.leads = [clue('unknown', 1), clue('price', 2), clue('price', 3), clue('cart', 4)]
  return context
}

test('CLI offers known operations in original tie order, once per operation across reviews', () => {
  const context = session()
  const source = structuredClone(context.state.leads)
  const suggest = () => present(executionGuidance(context, result, critic))
  assert.deepEqual(field(suggest(), 'lead'), clue('price', 2))
  const previous = present(context.state.offeredLeads)
  assert.deepEqual(field(suggest(), 'lead'), clue('cart', 4))
  assert.deepEqual(previous, ['price'])
  const exhausted = suggest()
  assert.equal(Object.hasOwn(exhausted, 'lead'), false)
  assert.deepEqual(context.state.offeredLeads, ['price', 'cart'])
  assert.deepEqual(context.state.leads, source)
})

test('stopped or empty portfolios never consume a lead or emit an empty lead field', () => {
  const closed = session()
  closed.state.closed = new Date().toISOString()
  const stopped = present(executionGuidance(closed, result, critic))
  assert.equal(stopped.left.stop, true)
  assert.equal(Object.hasOwn(stopped, 'lead'), false)
  assert.equal(Object.hasOwn(closed.state, 'offeredLeads'), false)
  const empty = session()
  empty.state.operations = []
  const guidance = present(executionGuidance(empty, result, critic))
  assert.equal(Object.hasOwn(guidance, 'operations'), false)
  assert.equal(Object.hasOwn(guidance, 'lead'), false)
  assert.equal(Object.hasOwn(empty.state, 'offeredLeads'), false)
})

test('a later clue with fewer checks wins before a more frequently checked operation', () => {
  const { state } = session()
  const operations = [
    { name: 'price', checks: 3 },
    { name: 'cart', checks: 1 },
  ]
  assert.deepEqual(offerLead(state, operations, { stop: false }), clue('cart', 4))
  assert.equal(offerLead(state, operations, { stop: true }), undefined)
  assert.deepEqual(state.offeredLeads, ['cart'])
  assert.deepEqual(offerLead(state, operations, { stop: false }), clue('price', 2))
  assert.deepEqual(state.offeredLeads, ['cart', 'price'])
  assert.equal(offerLead({}, operations, { stop: false }), undefined)
})
