import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { observedResult, openBridge } from '../../scripts/lab/investigation-bridge.js'
import { agentContext, assertNoLocations } from '../../scripts/lab/investigation-context.js'
import { engineEnvironment } from '../../scripts/lab/investigation-engine.js'
import {
  maxSequenceSteps,
  openExercise,
  parseSequence,
  type Simulator,
} from '../../scripts/lab/investigation-exercise.js'
import { prepareWorkspace } from '../../scripts/lab/investigation-workspace.js'
import { resolveProduct } from '../../src/cli/product/profile.js'

const localUrl = 'http://127.0.0.1:3311'
const docs = [{ id: 'lamp-guide', title: 'Lamp guide', text: 'The lamp starts off.' }]

function temporary(t: TestContext) {
  const base = mkdtempSync(join(tmpdir(), 'investigation-bridge-'))
  t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 3 }))
  return base
}

function input(folder: string, withKnowledge = false) {
  return { folder, ticket: 'Lamp stays on', manual: 'Toggle inverts it.', docs, withKnowledge }
}

async function served(t: TestContext, run: Simulator) {
  const server = await openExercise(run)
  t.after(() => server.close())
  return (body: string, type = 'application/json') =>
    fetch(server.url + '/exercise', { method: 'POST', body, headers: { 'content-type': type } })
}

function product(status: string, results?: unknown[]) {
  return {
    status: 'prepared',
    executionRequested: true,
    workflow: [{ skill: 'qa-investigar', manual: '/private/SKILL.md', next: null }],
    knowledge: { status, results },
    local: { gaps: [{ code: 'git-evidence-missing' }, { code: 'git-evidence-missing' }] },
  }
}

test('a sequence accepts only a bounded list of flat, finite steps', () => {
  const steps = [{ action: 'toggle', times: 2, force: false }]
  const parsed = parseSequence(steps)
  assert.deepEqual(parsed, steps)
  assert.notEqual(parsed[0], steps[0])
  const tooMany = Array.from({ length: maxSequenceSteps + 1 }, () => ({ action: 'toggle' }))
  const refused = [undefined, [], [{}], [{ at: null }], [{ at: { x: 1 } }], [{ at: NaN }], tooMany]
  for (const value of refused) assert.throws(() => parseSequence(value), /flat steps/)
})

test('the server passes the whole sequence to the simulator and returns its record', async (t) => {
  const received: unknown[] = []
  const post = await served(t, (steps) => {
    received.push(steps)
    return { on: steps.length % 2 === 1 }
  })
  const response = await post(JSON.stringify([{ action: 'toggle' }]))
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { on: true })
  assert.deepEqual(received, [[{ action: 'toggle' }]])
})

test('invalid calls never reach the simulator and its refusals are not successes', async (t) => {
  let calls = 0
  const post = await served(t, () => {
    calls++
    throw new Error('Unknown action')
  })
  assert.equal((await post('{')).status, 400)
  assert.equal((await post('[]')).status, 400)
  assert.equal((await post('[{"action":"toggle"}]', 'text/plain')).status, 403)
  assert.equal(calls, 0)
  const refused = await post('[{"action":"toggle"}]')
  assert.equal(refused.status, 422)
  assert.deepEqual(await refused.json(), { error: 'Unknown action' })
  assert.equal(calls, 1)
})

test('the workspace is an authorized product mission and withholds unused documents', (t) => {
  const folder = join(temporary(t), 'session')
  const { root, registry } = prepareWorkspace(input(folder), localUrl)
  const resolved = resolveProduct(root, registry)
  assert.equal(resolved?.mission.url, localUrl)
  assert.equal(resolved?.mission.authorized, true)
  assert.deepEqual(resolved?.scope.sources, [])
  assert.deepEqual(readdirSync(join(folder, 'products', 'investigation')), ['scope.json'])
})

test('requested knowledge is imported and granted to the mission', (t) => {
  const folder = join(temporary(t), 'session')
  const { root, registry } = prepareWorkspace(input(folder, true), localUrl)
  assert.deepEqual(resolveProduct(root, registry)?.scope.sources, ['lamp-guide'])
  assert.ok(existsSync(join(folder, 'products', 'investigation', '.qa', 'knowledge')))
})

test('a used, relative or versioned folder is refused without changing it', async (t) => {
  const base = temporary(t)
  const used = join(base, 'used')
  mkdirSync(used)
  writeFileSync(join(used, 'note.txt'), 'keep')
  const run = () => ({ on: true })
  await assert.rejects(openBridge({ ...input(used), run }), /new or empty/)
  assert.deepEqual(readdirSync(used), ['note.txt'])
  await assert.rejects(openBridge({ ...input('session'), run }), /absolute/)
  const checkout = join(base, 'checkout')
  mkdirSync(join(checkout, '.git'), { recursive: true })
  await assert.rejects(openBridge({ ...input(join(checkout, 'session')), run }), /outside Git/)
  assert.equal(existsSync(join(checkout, 'session')), false)
})

test('the engine receives its registry without credentials or outside QA settings', () => {
  const source = { Path: 'bin', QA_KNOWLEDGE_PILOT: 'expanded', SERVICE_TOKEN: 'x' }
  assert.deepEqual(engineEnvironment('registry.json', source), {
    Path: 'bin',
    QA_PRODUCT_REGISTRY: 'registry.json',
    QA_KNOWLEDGE_USAGE: '1',
  })
})

test('the agent context keeps references and removes files, manuals and the mission', () => {
  const hit = { id: 'k1', source: 'lamp-guide', text: 'Starts off', origin: 'inputs/a.md' }
  const base = { ticket: 'T', manual: 'M', orientation: 'Guide\nMore\n{"url":"' + localUrl + '"}' }
  const answer = product('consulted', [{ hits: [hit], context: JSON.stringify([hit]) }])
  const context = agentContext({ ...base, withKnowledge: true, product: answer })
  assert.deepEqual(context.knowledge, [
    { hits: [{ id: 'k1', source: 'lamp-guide', text: 'Starts off' }] },
  ])
  assert.equal(context.guidance, 'Guide\nMore')
  assert.deepEqual(context.skills, ['qa-investigar'])
  assert.deepEqual(context.gaps, ['git-evidence-missing'])
  assertNoLocations(context, ['/private', localUrl])
  const plain = { ...base, withKnowledge: false }
  assert.equal('knowledge' in agentContext({ ...plain, product: product('not-configured') }), false)
  assert.throws(() => agentContext({ ...plain, product: answer }), /knowledge lookup/)
  assert.throws(() => agentContext({ ...plain, product: { status: 'clarify' } }), /not prepare/)
})

test('a private location is found regardless of case and separators', () => {
  const context = { text: 'See c:/qa/Session/manual.md or C:\\QA\\Other' }
  assert.throws(() => assertNoLocations(context, ['C:\\QA\\session\\']), /private location/)
  assert.throws(() => assertNoLocations(context, ['c:/qa/other']), /private location/)
  assertNoLocations(context, ['C:\\QA\\absent'])
})

test('only a passed run with a flat API response counts as an observation', () => {
  const run = (status: string, body: unknown) => ({
    id: 'E1',
    status,
    observations: [{ step: 1, action: 'api', value: { status: 200, body } }],
  })
  assert.deepEqual(observedResult(run('passed', { on: true })), { id: 'E1', body: { on: true } })
  const refused = [run('failed', { on: true }), run('passed', null), { id: 'E1', status: 'error' }]
  for (const result of refused) assert.throws(() => observedResult(result), /did not observe/)
})
