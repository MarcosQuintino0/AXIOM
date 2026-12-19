import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { main } from '../../src/cli.js'
import {
  areas,
  coverageLedger,
  data,
  grantedSources,
  inbox,
  observation,
  operationalLab,
  playwrightReport,
  type ProductData,
  proofBytes,
  testScope,
} from '../support/operational-fixtures.js'

const selectors = Object.keys(areas)

/** A blocked operation exposes only its status and reason, never an area. */
function assertOperationBlocked(result: ProductData) {
  assert.equal(result.status, 'prepared')
  assert.equal(result.executionStarted, false)
  assert.deepEqual(Object.keys(result.evidence ?? {}).sort(), ['reason', 'status'])
  assert.equal(result.evidence?.status, 'blocked')
  assert.equal(typeof result.evidence?.reason, 'string')
  assert.ok(result.evidence?.reason)
}

/** Only the area of the selector is present, with no top-level status or reason. */
function assertOnly(result: ProductData, area: string) {
  assert.equal(result.status, 'prepared')
  assert.equal(result.product, 'records')
  assert.equal(result.executionStarted, false)
  assert.equal(result.ticket, undefined)
  assert.deepEqual(Object.keys(result.evidence ?? {}), [area])
}

test('a consulta só existe com QA_OPERATIONAL=1, seletor único e produto resolvido', async (t) => {
  const lab = operationalLab(t, { ticket: true })
  lab.operation()
  for (const disabled of [undefined, '0', 'true']) {
    if (disabled === undefined) delete process.env.QA_OPERATIONAL
    else process.env.QA_OPERATIONAL = disabled
    for (const selector of ['ticket', ...selectors]) await assert.rejects(data(lab.root, selector))
  }
  process.env.QA_OPERATIONAL = '1'
  for (const invalid of ['', 'report', 'proof', 'Ticket', 'retome a missão', 'workflow'])
    await assert.rejects(data(lab.root, invalid))
  await assert.rejects(main(lab.root, ['product-data']))
  await assert.rejects(main(lab.root, ['product-data', 'ticket', 'history']))
  await assert.rejects(data(lab.base, 'ticket'))
  lab.twin()
  await assert.rejects(data(lab.root, 'ticket'))
  delete process.env.QA_PRODUCT_REGISTRY
  await assert.rejects(data(lab.root, 'ticket'))
  assert.equal(existsSync(join(lab.root, '.qa')), false)
})

test('o chamado vem só da missão e nunca traz evidência', async (t) => {
  const lab = operationalLab(t, { ticket: true })
  lab.stage('playwright', playwrightReport(observation()))
  const expected = {
    status: 'prepared',
    product: 'records',
    delivery: lab.delivery,
    executionStarted: false,
    ticket: { title: 'Exclusão', description: 'Excluir o alvo' },
  }
  assert.deepEqual(await data(lab.root, 'ticket'), expected)
  lab.operation()
  assert.deepEqual(await data(lab.root, 'ticket'), expected)
  lab.operation({ schema: 2 })
  assert.deepEqual(await data(lab.root, 'ticket'), expected)
  for (const selector of selectors) assert.equal((await data(lab.root, selector)).ticket, undefined)
  assert.equal(existsSync(join(lab.root, '.qa')), false)
})

test('chamado ausente fica explícito na consulta do chamado', async (t) => {
  const lab = operationalLab(t)
  lab.operation()
  const result = await data(lab.root, 'ticket')
  assert.deepEqual(result, {
    status: 'prepared',
    product: 'records',
    delivery: lab.delivery,
    executionStarted: false,
    ticket: null,
  })
})

test('sem manifesto ou com manifesto inválido toda área fica bloqueada sem chave', async (t) => {
  const lab = operationalLab(t)
  lab.stage('playwright', playwrightReport(observation()))
  lab.stage('events', inbox())
  const variants: (() => void)[] = [
    () => undefined,
    () => lab.stage('operation', '{'),
    () => lab.operation({ extra: true }),
    () => lab.operation({ schema: 2 }),
    () => lab.operation({ delivery: { ...lab.delivery, version: '3' } }),
    () => lab.operation({ run: 'run 7' }),
    () => lab.operation({ previous: '2' }),
    () => lab.operation({ previous: 'v 1' }),
    () => lab.operation({ sources: [...grantedSources, 'production'] }),
    () => lab.operation({ sources: 'playwright' }),
  ]
  for (const prepare of variants) {
    prepare()
    for (const selector of selectors) assertOperationBlocked(await data(lab.root, selector))
  }
})

test('fonte não concedida pela operação bloqueia a consulta inteira', async (t) => {
  const lab = operationalLab(t)
  lab.stage('playwright', playwrightReport(observation()))
  lab.stage('events', inbox())
  lab.stage('coverage', coverageLedger(proofBytes('defective', '1'), proofBytes('corrected', '2')))
  lab.operation({ sources: ['rules'] })
  for (const selector of ['playwright', 'coverage', 'events'])
    assertOperationBlocked(await data(lab.root, selector))
  lab.operation({ sources: ['playwright'] })
  assertOnly(await data(lab.root, 'playwright'), 'report')
  assertOperationBlocked(await data(lab.root, 'events'))
  assertOperationBlocked(await data(lab.root, 'coverage'))
})

test('cada seletor devolve só a sua área, mesmo com todas as fontes preparadas', async (t) => {
  const lab = operationalLab(t, { ticket: true })
  lab.operation()
  lab.stage('playwright', playwrightReport(observation()))
  lab.stage('events', inbox())
  const statuses: Record<string, string> = {
    history: 'available',
    playwright: 'available',
    coverage: 'blocked',
    events: 'available',
  }
  for (const [selector, area] of Object.entries(areas)) {
    const result = await data(lab.root, selector)
    assertOnly(result, area)
    assert.deepEqual(result.delivery, lab.delivery)
    assert.equal(result.evidence?.[area]?.status, statuses[selector])
  }
  assert.equal(existsSync(join(lab.root, '.qa')), false)
})

test('o diagnóstico lê só o Playwright local da mesma entrega, escopo e critério', async (t) => {
  const lab = operationalLab(t)
  lab.operation()
  const missing = await data(lab.root, 'playwright')
  assertOnly(missing, 'report')
  assert.equal(missing.evidence?.report?.status, 'blocked')
  assert.equal(typeof missing.evidence?.report?.reason, 'string')
  assert.equal(missing.evidence?.report?.data, undefined)

  lab.stage('playwright', playwrightReport(observation()))
  const result = await data(lab.root, 'playwright')
  assertOnly(result, 'report')
  assert.equal(result.evidence?.report?.status, 'available')
  assert.equal(result.evidence?.report?.reason, undefined)
  assert.equal(result.evidence?.report?.data?.attempts.length, 1)
  assert.equal(existsSync(join(lab.root, '.qa')), false)

  const foreign = [
    observation({ scope: { ...testScope, testRevision: 'other-v1' } }),
    observation({ scope: { ...testScope, product: 'other-records' } }),
    observation({ delivery: '1' }),
    observation({ criterion: { source: 'criteria:OTHER', revision: 'c1' } }),
  ]
  for (const entry of foreign) {
    lab.stage('playwright', playwrightReport(entry))
    const blocked = await data(lab.root, 'playwright')
    assertOnly(blocked, 'report')
    assert.equal(blocked.evidence?.report?.status, 'blocked')
    assert.equal(blocked.evidence?.report?.data, undefined)
  }
  lab.stage('playwright', '{"suites": [], "suites": []}')
  assert.equal((await data(lab.root, 'playwright')).evidence?.report?.status, 'blocked')
})

test('a cobertura exige os bytes das duas entregas e cai após a revogação', async (t) => {
  const lab = operationalLab(t)
  lab.operation()
  const defective = proofBytes('defective', '1')
  const corrected = proofBytes('corrected', '2')
  const proof = async () => {
    const result = await data(lab.root, 'coverage')
    assertOnly(result, 'proof')
    return result.evidence?.proof
  }
  const absent = await proof()
  assert.equal(absent?.status, 'blocked')
  assert.equal(absent?.data, undefined)

  lab.stage('coverage', coverageLedger(defective, corrected))
  const without = await proof()
  assert.equal(without?.status, 'available')
  assert.equal(without?.data?.verdict, 'unknown')
  assert.ok(without?.data?.proofs.every((item) => !item.accepted))

  lab.proof(defective)
  lab.proof(corrected)
  const covered = await proof()
  assert.equal(covered?.data?.verdict, 'covered')
  assert.equal(covered?.data?.reason, 'detected-before-and-passed-after')

  const { sha256 } = coverageLedger(defective, corrected).proofs[0] ?? { sha256: '' }
  lab.stage('coverage', coverageLedger(defective, corrected, [sha256]))
  const revoked = await proof()
  assert.equal(revoked?.data?.verdict, 'not-demonstrated')
  assert.equal(revoked?.data?.proofs[0]?.problem, 'revoked')
})

test('cobertura de outro critério ou entrega trocada não vale como prova', async (t) => {
  const lab = operationalLab(t)
  const corrected = proofBytes('corrected', '2')
  const wrong = proofBytes('defective', '9')
  lab.proof(corrected)
  lab.proof(wrong)
  lab.stage('coverage', coverageLedger(wrong, corrected))
  const blocked = async () => {
    const result = await data(lab.root, 'coverage')
    assertOnly(result, 'proof')
    assert.equal(result.evidence?.proof?.status, 'blocked')
    assert.equal(result.evidence?.proof?.data, undefined)
  }
  lab.operation()
  await blocked()
  lab.operation({ previous: undefined })
  await blocked()
  lab.operation({ revision: 'c2' })
  await blocked()
})

test('eventos só geram recomendações do produto, sem fila nem escrita', async (t) => {
  const lab = operationalLab(t)
  lab.operation()
  const missing = await data(lab.root, 'events')
  assertOnly(missing, 'events')
  assert.equal(missing.evidence?.events?.status, 'blocked')

  lab.stage('events', inbox())
  const result = await data(lab.root, 'events')
  assertOnly(result, 'events')
  assert.equal(result.evidence?.events?.status, 'available')
  const events = result.evidence?.events?.data
  assert.deepEqual(
    events?.recommendations.map((item) => [item.eventId, item.execution]),
    [['merge-1', 'none']],
  )
  assert.deepEqual(events?.excluded, [{ eventId: 'merge-2', reason: 'out-of-scope' }])
  assert.deepEqual(events?.actions, {
    recommended: 1,
    excluded: 1,
    triggered: 0,
    externalWrites: 0,
  })
  for (const stale of [inbox('2026-07-01'), inbox('2026-08-01', 'north')]) {
    lab.stage('events', stale)
    const blocked = await data(lab.root, 'events')
    assertOnly(blocked, 'events')
    assert.equal(blocked.evidence?.events?.status, 'blocked')
    assert.equal(blocked.evidence?.events?.data, undefined)
  }
  assert.equal(existsSync(join(lab.root, '.qa')), false)
})

test('nested missions cannot borrow a parent inbox or manifest', async (t) => {
  const lab = operationalLab(t)
  lab.operation()
  lab.stage('events', inbox())
  const child = join(lab.root, 'missions', 'child')
  mkdirSync(join(child, 'inputs'), { recursive: true })
  copyFileSync(join(lab.root, 'mission.json'), join(child, 'mission.json'))
  assertOperationBlocked(await data(child, 'events'))
  copyFileSync(join(lab.root, 'inputs', 'operation.json'), join(child, 'inputs', 'operation.json'))
  assert.equal((await data(child, 'events')).evidence?.events?.status, 'blocked')
  assert.equal((await data(lab.root, 'events')).evidence?.events?.status, 'available')
})

test('oversized inboxes and long proof lists fail closed', async (t) => {
  const lab = operationalLab(t)
  lab.operation()
  writeFileSync(
    join(lab.root, 'inputs', 'events.json'),
    ' '.repeat(4 * 1024 * 1024) + JSON.stringify(inbox()),
  )
  assert.equal((await data(lab.root, 'events')).evidence?.events?.status, 'blocked')
  const ledger = coverageLedger(proofBytes('defective', '1'), proofBytes('corrected', '2'))
  lab.stage('coverage', { ...ledger, proofs: Array.from({ length: 51 }, () => ledger.proofs[0]) })
  assert.equal((await data(lab.root, 'coverage')).evidence?.proof?.status, 'blocked')
})
