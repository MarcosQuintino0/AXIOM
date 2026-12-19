import assert from 'node:assert/strict'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { main } from '../../src/cli.js'
import { ingestKnowledge } from '../../src/context/knowledge/index.js'
import { sprintItemId } from '../../src/context/knowledge/sprints.js'
import {
  data,
  decision,
  grantedSources,
  operationalLab,
  reference,
  rule,
  sprintExport,
} from '../support/operational-fixtures.js'

type SyncLog = { status: string; added: string[]; export?: { id: string; revision: number } }

const sync = (root: string, ...args: string[]) => main<SyncLog>(root, ['product-sync', ...args])

/** Rule `rule-30` confirmed by an independent decision valid on the lab date. */
function confirmedLab(t: TestContext) {
  const lab = operationalLab(t)
  const observed = ingestKnowledge(lab.home, lab.scope, { items: [rule('rule-30', '30 dias')] })
  ingestKnowledge(lab.home, lab.scope, { items: [decision(observed, 'rule-30')] })
  lab.operation()
  return lab
}

/** History query that must expose only an available history area. */
async function history(root: string) {
  const result = await data(root, 'history')
  assert.equal(result.status, 'prepared')
  assert.equal(result.executionStarted, false)
  assert.equal(result.ticket, undefined)
  assert.deepEqual(Object.keys(result.evidence ?? {}), ['history'])
  assert.equal(result.evidence?.history?.status, 'available')
  const found = result.evidence?.history?.data
  assert.ok(found)
  return found
}

test('controle útil confirmado e vigente é aplicado só dentro das fontes da operação', async (t) => {
  const lab = confirmedLab(t)
  const used = await history(lab.root)
  assert.deepEqual(await history(lab.root), used)
  assert.equal(used.decision, 'apply-reviewed-rule')
  assert.deepEqual(
    used.used.map(({ id, source }) => [id, source]),
    [['rule-30', 'rules']],
  )
  assert.deepEqual(used.offered, grantedSources)
  assert.deepEqual(used.consulted.sort(), ['decisions', 'rules'])
  assert.equal(used.status.state, 'confirmed')

  lab.operation({ sources: ['playwright', 'rules'] })
  const narrowed = await history(lab.root)
  assert.deepEqual(narrowed.offered, ['playwright', 'rules'])
  assert.deepEqual(narrowed.consulted, ['rules'])
  assert.deepEqual(narrowed.used, [])
  assert.equal(narrowed.decision, 'seek-current-rule')

  lab.operation({ source: 'criteria:OTHER' })
  const other = await history(lab.root)
  assert.equal(other.status.state, 'absent')
  assert.deepEqual(other.used, [])
})

test('controle com revisão vencida não é usado como regra atual', async (t) => {
  const lab = operationalLab(t)
  const earlier = { ...lab.scope, asOf: '2026-06-10' }
  const observed = ingestKnowledge(lab.home, earlier, { items: [rule('rule-30', '30 dias')] })
  ingestKnowledge(lab.home, earlier, {
    items: [decision(observed, 'rule-30', '2026-06-10', '2026-06-20')],
  })
  lab.operation()
  const expired = await history(lab.root)
  assert.equal(expired.status.state, 'observed')
  assert.deepEqual(expired.used, [])
  assert.equal(expired.decision, 'seek-current-rule')
})

test('proposta contraditória pede revisão e continua visível mesmo após a fonte cair', async (t) => {
  const lab = confirmedLab(t)
  lab.stage('sprints', sprintExport('60 dias'))
  const imported = await sync(lab.root)
  const proposal = sprintItemId('sprint-1', '101', 1)
  assert.deepEqual(imported.added, [proposal])
  const disputed = await history(lab.root)
  assert.equal(disputed.decision, 'request-review')
  assert.deepEqual(disputed.used, [])
  assert.deepEqual(
    disputed.proposals.map((item) => item.id),
    [proposal],
  )
  assert.ok(disputed.status.conflicts.length > 0)

  rmSync(join(lab.root, 'inputs', 'sprints.json'))
  assert.equal((await sync(lab.root)).status, 'unavailable')
  const stale = await history(lab.root)
  assert.deepEqual(stale.proposals, [])
  assert.equal(stale.decision, 'request-review')
})

test('o controle confirmado de um produto nunca é usado por outro produto', async (t) => {
  const lab = confirmedLab(t)
  const other = lab.add('ledger', 'other-records')
  const manifest = {
    schema: 1,
    delivery: lab.delivery,
    source: reference.source,
    revision: reference.revision,
    run: 'run-7',
    testRevision: 'persistence-v1',
    project: 'records-suite',
    sources: grantedSources,
  }
  const operation = join(other.root, 'inputs', 'operation.json')
  writeFileSync(operation, JSON.stringify(manifest))
  const borrowed = await data(other.root, 'history')
  assert.equal(borrowed.product, 'ledger')
  assert.equal(borrowed.status, 'prepared')
  assert.deepEqual(Object.keys(borrowed.evidence ?? {}).sort(), ['reason', 'status'])
  assert.equal(borrowed.evidence?.status, 'blocked')

  writeFileSync(operation, JSON.stringify({ ...manifest, delivery: other.delivery }))
  const own = await history(other.root)
  assert.deepEqual(own.used, [])
  assert.deepEqual(own.consulted, [])
  assert.equal(own.decision, 'seek-current-rule')
  assert.equal((await history(lab.root)).decision, 'apply-reviewed-rule')
})

test('acervo ilegível bloqueia o histórico sem impedir a preparação', async (t) => {
  const lab = confirmedLab(t)
  lab.damageKnowledge()
  const result = await data(lab.root, 'history')
  assert.equal(result.status, 'prepared')
  assert.equal(result.executionStarted, false)
  assert.deepEqual(Object.keys(result.evidence ?? {}), ['history'])
  assert.equal(result.evidence?.history?.status, 'blocked')
  assert.equal(typeof result.evidence?.history?.reason, 'string')
  assert.equal(result.evidence?.history?.data, undefined)
  const ticket = await data(lab.root, 'ticket')
  assert.equal(ticket.status, 'prepared')
  assert.equal(ticket.ticket, null)
  assert.equal(ticket.evidence, undefined)
})

test('product-sync exige configuração explícita, gravação e a fonte de sprints', async (t) => {
  const lab = operationalLab(t)
  await assert.rejects(sync(lab.root))
  lab.operation({ sources: ['playwright'] })
  await assert.rejects(sync(lab.root), /Sprints access required/)
  lab.operation()
  await assert.rejects(sync(lab.root, 'inputs/sprints.json'), /Explicit operational setup/)
  delete process.env.QA_OPERATIONAL
  await assert.rejects(sync(lab.root), /Explicit operational setup/)
  process.env.QA_OPERATIONAL = '1'

  assert.equal((await sync(lab.root)).status, 'unavailable')
  lab.stage('sprints', sprintExport('30 dias'))
  const first = await sync(lab.root)
  assert.equal(first.status, 'imported')
  assert.deepEqual(first.export, { id: 'sprint-1', revision: 1, day: '2026-06-30' })
  const replay = await sync(lab.root)
  assert.equal(replay.status, 'unchanged')
  assert.deepEqual(replay.added, [])
  const proposed = await history(lab.root)
  assert.equal(proposed.status.state, 'proposed')
  assert.equal(proposed.decision, 'seek-current-rule')

  delete process.env.QA_PRODUCT_REGISTRY
  await assert.rejects(sync(lab.root), /Recording not allowed/)
})

test('perfil somente leitura nunca sincroniza sprints', async (t) => {
  const lab = operationalLab(t, { access: 'read' })
  lab.operation()
  lab.stage('sprints', sprintExport('30 dias'))
  await assert.rejects(sync(lab.root), /Recording not allowed/)
})
