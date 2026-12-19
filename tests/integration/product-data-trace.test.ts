import assert from 'node:assert/strict'
import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { main } from '../../src/cli.js'
import { ingestKnowledge } from '../../src/context/knowledge/index.js'
import {
  coverageLedger,
  data,
  decision,
  inbox,
  observation,
  operationalLab,
  playwrightReport,
  type ProductData,
  proofBytes,
  reference,
  rule,
  sprintExport,
} from '../support/operational-fixtures.js'

type Trace = {
  id: string
  area: string
  sources: string[]
  delivery: string
  criterion: string | null
  revision: string | null
  moment: string
  attempt: string | null
  availability: string
  access: { kind: string; corporate: boolean }
  files: { label: string; bytes: number | null }[]
  context: { readBytes: number; returnedBytes: number; usedBytes: null }
  unchanged: boolean
}

type Traced = ProductData & { trace: Trace }

const traced = (root: string, selector: string) =>
  main<Traced>(root, ['product-data', selector, '--trace'])

const journey = ['ticket', 'history', 'playwright', 'coverage', 'events']

/** Every file under a folder with its size and modification time, sorted. */
function tree(folder: string) {
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .sort()
    .map((name) => {
      const entry = lstatSync(join(folder, name))
      return [name, entry.isFile() ? entry.size : -1, entry.mtimeMs]
    })
}

/** Lab with a confirmed rule and every local source staged with synthetic data. */
function fullLab(t: TestContext) {
  const lab = operationalLab(t, { ticket: true })
  const observed = ingestKnowledge(lab.home, lab.scope, { items: [rule('rule-30', '30 dias')] })
  ingestKnowledge(lab.home, lab.scope, { items: [decision(observed, 'rule-30')] })
  lab.operation()
  lab.stage('playwright', playwrightReport(observation()))
  lab.stage('events', inbox())
  const defective = proofBytes('defective', '1')
  const corrected = proofBytes('corrected', '2')
  lab.stage('coverage', coverageLedger(defective, corrected))
  lab.proof(defective)
  lab.proof(corrected)
  return lab
}

async function availability(root: string, selector: string) {
  return (await traced(root, selector)).trace.availability
}

test('traces five local queries without changing the default output', async (t) => {
  const lab = fullLab(t)
  const before = [tree(lab.root), tree(lab.home)]
  const traces: Trace[] = []
  for (const selector of journey) {
    const plain = await data(lab.root, selector)
    const { trace, ...rest } = await traced(lab.root, selector)
    assert.deepEqual(rest, plain)
    assert.equal(trace.area, selector)
    assert.equal(trace.availability, 'available')
    assert.deepEqual(trace.access, { kind: 'local-file', corporate: false })
    assert.equal(trace.delivery, '2')
    assert.equal(trace.moment, lab.scope.asOf)
    assert.equal(trace.unchanged, true)
    assert.equal(trace.context.usedBytes, null)
    const returned = selector === 'ticket' ? plain.ticket : plain.evidence
    assert.equal(trace.context.returnedBytes, Buffer.byteLength(JSON.stringify(returned)))
    const read = trace.files.reduce((sum, file) => sum + (file.bytes ?? 0), 0)
    assert.equal(trace.context.readBytes, read)
    assert.ok(read > 0)
    assert.deepEqual(await traced(lab.root, selector), { ...plain, trace })
    traces.push(trace)
  }
  const [ticket, history, playwright, coverage, events] = traces
  assert.deepEqual([ticket?.revision, ticket?.attempt, ticket?.criterion], [null, null, null])
  assert.deepEqual(ticket?.sources, ['mission'])
  assert.deepEqual(
    ticket?.files.map((file) => file.label),
    ['mission.json'],
  )
  for (const trace of [history, playwright, coverage, events]) {
    assert.equal(trace?.revision, reference.revision)
    assert.equal(trace?.criterion, reference.source)
    assert.equal(trace?.attempt, 'run-7')
    assert.equal(trace?.files[0]?.label, 'inputs/operation.json')
  }
  assert.deepEqual(history?.sources, lab.scope.sources)
  assert.equal(history?.files[1]?.label, 'knowledge-store')
  assert.deepEqual(playwright?.sources, ['playwright'])
  assert.equal(coverage?.files.length, 4)
  assert.ok(coverage?.files.slice(2).every((file) => file.label.startsWith('inputs/proofs/')))
  assert.equal(new Set(traces.map((trace) => trace.id)).size, journey.length)
  assert.deepEqual([tree(lab.root), tree(lab.home)], before)
  assert.equal(existsSync(join(lab.root, '.qa')), false)
})

test('distinguishes missing, empty and invalid data on replay', async (t) => {
  const lab = fullLab(t)
  const available = (await traced(lab.root, 'playwright')).trace
  rmSync(join(lab.root, 'inputs', 'playwright.json'))
  const missing = await traced(lab.root, 'playwright')
  assert.equal(missing.evidence?.report?.status, 'blocked')
  assert.equal(missing.trace.availability, 'missing')
  assert.equal(missing.trace.files[1]?.bytes, null)
  assert.notEqual(missing.trace.id, available.id)
  assert.ok(missing.trace.context.readBytes < available.context.readBytes)
  lab.stage('playwright', '')
  assert.equal(await availability(lab.root, 'playwright'), 'empty')
  lab.stage('playwright', '{')
  assert.equal(await availability(lab.root, 'playwright'), 'error')
  lab.stage('playwright', playwrightReport(observation()))
  const restored = (await traced(lab.root, 'playwright')).trace
  assert.deepEqual({ ...restored, id: available.id }, available)
  for (const selector of ['coverage', 'events']) {
    rmSync(join(lab.root, 'inputs', selector + '.json'))
    assert.equal(await availability(lab.root, selector), 'missing')
  }
})

test('distinguishes missing, empty, conflicting and invalid history', async (t) => {
  const lab = operationalLab(t)
  lab.operation()
  assert.equal(await availability(lab.root, 'history'), 'missing')
  assert.equal(existsSync(join(lab.home, '.qa')), false)
  const observed = ingestKnowledge(lab.home, lab.scope, { items: [rule('rule-30', '30 dias')] })
  ingestKnowledge(lab.home, lab.scope, { items: [decision(observed, 'rule-30')] })
  lab.operation({ sources: ['events'] })
  assert.equal(await availability(lab.root, 'history'), 'empty')
  lab.operation()
  assert.equal(await availability(lab.root, 'history'), 'available')
  lab.stage('sprints', sprintExport('60 dias'))
  await main(lab.root, ['product-sync'])
  const disputed = await traced(lab.root, 'history')
  assert.equal(disputed.evidence?.history?.data?.decision, 'request-review')
  assert.equal(disputed.trace.availability, 'conflict')
  lab.damageKnowledge()
  assert.equal(await availability(lab.root, 'history'), 'error')
})

test('hides the store path when history cannot be read', async (t) => {
  const lab = operationalLab(t)
  lab.operation()
  writeFileSync(join(lab.home, '.qa'), 'not a folder')
  const result = await traced(lab.root, 'history')
  assert.equal(result.evidence?.history?.status, 'blocked')
  assert.equal(result.trace.availability, 'error')
  assert.deepEqual(result.trace.files[1], { label: 'knowledge-store', bytes: null })
  assert.ok(!JSON.stringify(result.trace).includes(lab.base))
})

test('checks source grants before tracing', async (t) => {
  const lab = fullLab(t)
  lab.operation({ sources: ['rules'] })
  const denied = await traced(lab.root, 'playwright')
  assert.deepEqual(denied.evidence, { status: 'blocked', reason: 'source-not-granted' })
  assert.equal(denied.trace.availability, 'not-granted')
  assert.deepEqual(
    denied.trace.files.map((file) => file.label),
    ['inputs/operation.json'],
  )
  lab.operation({ schema: 2 })
  const invalid = await traced(lab.root, 'events')
  assert.equal(invalid.trace.availability, 'blocked')
  assert.deepEqual([invalid.trace.revision, invalid.trace.attempt], [null, null])
  assert.deepEqual(invalid.trace.sources, ['events'])
  assert.deepEqual((await traced(lab.root, 'history')).trace.sources, [])
  lab.stage('operation', '')
  assert.equal(await availability(lab.root, 'events'), 'empty')
  rmSync(join(lab.root, 'inputs', 'operation.json'))
  assert.equal(await availability(lab.root, 'coverage'), 'missing')
})

test('does not grant access and identifies an empty ticket', async (t) => {
  const lab = operationalLab(t)
  assert.equal(await availability(lab.root, 'ticket'), 'empty')
  for (const args of [
    ['history', '--Trace'],
    ['history', '--trace', 'extra'],
    ['--trace', 'history'],
    ['ticket', '--trace=1'],
    ['--trace'],
  ])
    await assert.rejects(main(lab.root, ['product-data', ...args]))
  delete process.env.QA_OPERATIONAL
  await assert.rejects(traced(lab.root, 'ticket'))
  process.env.QA_OPERATIONAL = '1'
  await assert.rejects(traced(lab.base, 'ticket'))
  delete process.env.QA_PRODUCT_REGISTRY
  await assert.rejects(traced(lab.root, 'ticket'))
})

test('distinguishes ticket revisions even when file metadata match', async (t) => {
  const lab = operationalLab(t, { ticket: true })
  const file = join(lab.root, 'mission.json')
  const text = readFileSync(file, 'utf8')
  const fixed = new Date('2026-12-18T12:00:00Z')
  utimesSync(file, fixed, fixed)
  const first = await traced(lab.root, 'ticket')
  writeFileSync(file, text.replace('Excluir o alvo', 'Excluir o item'))
  utimesSync(file, fixed, fixed)
  const second = await traced(lab.root, 'ticket')
  assert.notDeepEqual(first.ticket, second.ticket)
  assert.deepEqual(first.trace.files, second.trace.files)
  assert.notEqual(first.trace.id, second.trace.id)
})
