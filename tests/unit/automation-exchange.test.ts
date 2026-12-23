import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { promisify } from 'node:util'

import {
  catalog,
  createExchangeExample,
  scope,
} from '../../examples/automation-exchange/example.js'
import { ingestKnowledge, type KnowledgeItem } from '../../src/context/knowledge/index.js'
import { applyPreview, preview, readCollection } from '../../src/context/knowledge/onboarding.js'
import { exchangeCommand } from '../../src/modules/automation/maintenance/exchange/index.js'
import type { ExchangeReport } from '../../src/modules/automation/maintenance/exchange/model.js'
import { taskContext } from '../../src/modules/knowledge/task.js'

const CATALOG = 'catalog.json'
const DIVERGENT = 'qa/intercambio.json'
const CORRECTED = 'qa/intercambio-corrigido.json'
const ENDPOINT = 'POST /reservas/{id}/cancelar'
const run = promisify(execFile)

/** Operator side of the flow: only these steps write, and never the command under test. */
function operator(t: TestContext) {
  const parent = mkdtempSync(join(tmpdir(), 'qa-exchange-'))
  t.after(() => rmSync(parent, { recursive: true, force: true }))
  const root = createExchangeExample(join(parent, 'qa'))
  const save = (path: string, content: unknown) => {
    const file = join(root, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content))
  }
  const [product] = structuredClone(catalog.products)
  assert.ok(product)
  const sources: object[] = product.sources
  const grant = structuredClone(scope)
  const apply = () => {
    const { token, issues } = preview(root, grant, CATALOG)
    assert.ok(token, JSON.stringify(issues))
    return applyPreview(root, grant, CATALOG, token)
  }
  const register = () => {
    save(CATALOG, { products: [{ ...product, sources }] })
    save('scope.json', grant)
  }
  const accept = ({ material }: ExchangeReport) => {
    assert.equal(material.status, 'preview-required')
    for (const { path, content } of material.files) save(path, content)
    sources.push(...material.catalogSources)
    grant.sources.push(...material.missingGrants)
    register()
    return apply()
  }
  const ask = (task: string, text: string) =>
    taskContext(readCollection(root, grant, CATALOG), task, { text, limit: 20, maxChars: 40000 })
  return { root, save, grant, apply, register, accept, ask }
}

/** Fingerprint every file, so that any write by the command is visible. */
function files(root: string) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
    .map((file) => [file, createHash('sha256').update(readFileSync(file)).digest('hex')])
}

/** The independent person fills what the draft leaves open and syncs a stored source. */
function decide(report: ExchangeReport, verdict: 'confirmed' | 'refuted'): KnowledgeItem {
  const [draft] = report.decisions
  assert.ok(draft)
  const { item } = draft
  return {
    ...item,
    source: 'pareceres',
    origin: 'parecer.md',
    line: 1,
    validFrom: scope.asOf,
    validTo: '2027-12-14',
    review: {
      ...item.review,
      reviewedOn: scope.asOf,
      author: report.responsible,
      reviewer: report.reviewer,
      verdict,
      reason: 'Reproduced with fresh synthetic data.',
    },
  }
}

const natures = ({ proposals }: ExchangeReport) =>
  proposals.map(({ tag, state }) => [tag.kind, tag.nature, state].join(' ')).sort()

test('a divergence travels to plan and investigate without becoming a rule', async (t) => {
  const { root, apply, accept, ask } = operator(t)
  apply()
  const before = files(root)
  const report = await exchangeCommand(root, DIVERGENT)
  assert.deepEqual(files(root), before)
  assert.deepEqual(
    [report.status, report.acceptance, report.applied],
    ['review', 'not-granted', false],
  )
  assert.deepEqual(
    report.criteria.map(({ state }) => state),
    ['linked', 'linked'],
  )
  assert.ok(natures(report).includes('evidence divergence new'))
  assert.ok(natures(report).includes('test control new'))
  assert.doesNotMatch(JSON.stringify(report.proposals), /cancelada"|"paga"|r-1|caso-1/u)
  assert.equal(accept(report).conflicts.length, 0)
  for (const task of ['plan', 'investigate']) {
    const found = ask(task, ENDPOINT)
    const own = found.hits.filter(({ source }) => source.startsWith('automacao-reservas.'))
    assert.ok(own.some(({ kind }) => kind === 'evidence'))
    assert.ok(own.every(({ kind, claim }) => kind !== 'rule' && claim === undefined))
    const roles = new Map(found.citations.map(({ id, role }) => [id, role]))
    assert.ok(own.every(({ id }) => roles.get(id) === 'observation'))
  }
  assert.equal(ask('plan', ENDPOINT).nextAction, 'review-omissions')
})

test('repeating the exchange after applying it proposes nothing again', async (t) => {
  const { root, apply, accept } = operator(t)
  apply()
  const first = await exchangeCommand(root, DIVERGENT)
  assert.deepEqual(await exchangeCommand(root, DIVERGENT), first)
  const { revision } = accept(first)
  const second = await exchangeCommand(root, DIVERGENT)
  assert.ok(second.proposals.length > 0)
  assert.ok(second.proposals.every(({ state }) => state === 'known'))
  assert.equal(second.material.status, 'empty')
  assert.deepEqual(second.outdated, [])
  assert.equal(second.identity.collectionRevision, revision)
})

test('only a completed independent decision suggests a protected regression', async (t) => {
  const { root, grant, apply, accept } = operator(t)
  apply()
  accept(await exchangeCommand(root, DIVERGENT))
  const waiting = await exchangeCommand(root, DIVERGENT)
  assert.equal(waiting.decisions.length, 1)
  assert.deepEqual(waiting.regressions, [])
  const draft: unknown = { items: waiting.decisions.map(({ item }) => item) }
  writeFileSync(join(root, 'draft.json'), JSON.stringify(draft))
  const incomplete = JSON.parse(readFileSync(join(root, 'draft.json'), 'utf8'))
  assert.throws(() => ingestKnowledge(root, grant, incomplete))

  ingestKnowledge(root, grant, { items: [decide(waiting, 'confirmed')] })
  const suite = files(join(root, 'suite'))
  const confirmed = await exchangeCommand(root, DIVERGENT)
  assert.deepEqual(files(join(root, 'suite')), suite)
  assert.deepEqual(confirmed.decisions, [])
  const [suggestion] = confirmed.regressions
  assert.ok(suggestion)
  assert.equal(confirmed.regressions.length, 1)
  // The example requirement already names the regression that it guards.
  assert.equal(suggestion.action, 'keep-protection')
  assert.equal(suggestion.requirement, 'RES-01-RELEITURA')
  assert.equal(suggestion.source.source, 'pareceres')
  assert.deepEqual(
    suggestion.cases.map(({ id }) => id),
    ['RES-01-CANCELA'],
  )
  assert.equal(suggestion.expected, 'author-must-derive-from-rule')
})

test('a refuted divergence asks to review the expectation, never to protect it', async (t) => {
  const { root, grant, apply, accept } = operator(t)
  apply()
  accept(await exchangeCommand(root, DIVERGENT))
  ingestKnowledge(root, grant, {
    items: [decide(await exchangeCommand(root, DIVERGENT), 'refuted')],
  })
  const { regressions } = await exchangeCommand(root, DIVERGENT)
  assert.deepEqual(
    regressions.map(({ action }) => action),
    ['review-expectation'],
  )
})

test('the corrected delivery adds new sources and keeps the confirmed history', async (t) => {
  const { root, grant, apply, accept } = operator(t)
  apply()
  accept(await exchangeCommand(root, DIVERGENT))
  ingestKnowledge(root, grant, {
    items: [decide(await exchangeCommand(root, DIVERGENT), 'confirmed')],
  })
  const fixed = await exchangeCommand(root, CORRECTED)
  assert.ok(natures(fixed).includes('test control changed'))
  assert.ok(natures(fixed).includes('evidence control new'))
  assert.deepEqual(
    fixed.outdated.map(({ reason }) => reason),
    ['result-changed'],
  )
  accept(fixed)
  const view = readCollection(root, grant, CATALOG)
  assert.ok(view.items.some(({ kind }) => kind === 'decision'))
  assert.equal((await exchangeCommand(root, CORRECTED)).material.status, 'empty')
})

test('a revised rule invalidates the link and withholds its proposals', async (t) => {
  const { root, save, apply, accept, register } = operator(t)
  apply()
  accept(await exchangeCommand(root, DIVERGENT))
  save(
    'inputs/reservas/contrato.md',
    'Cancelar uma reserva paga exige motivo.\nUma reserva encerrada não é cancelada.\n',
  )
  register()
  apply()
  const report = await exchangeCommand(root, DIVERGENT)
  assert.deepEqual(
    report.criteria.map(({ state }) => state),
    ['changed', 'linked'],
  )
  assert.ok(report.proposals.every(({ rule }) => rule !== 'RES-01'))
  assert.ok(report.pending.some(({ reason }) => reason === 'criterion-changed'))
  assert.ok(report.outdated.some(({ reason }) => reason === 'criterion-revised'))
  assert.ok(report.regressions.some(({ action }) => action === 'revise-requirement'))
  assert.deepEqual(report.decisions, [])
})

test('a relinked rule asks for a new review that can join the old one', async (t) => {
  const { root, save, grant, apply, accept, register } = operator(t)
  apply()
  accept(await exchangeCommand(root, DIVERGENT))
  const old = decide(await exchangeCommand(root, DIVERGENT), 'confirmed')
  ingestKnowledge(root, grant, { items: [old] })

  // The operator links the same suite revision to another approved rule record.
  const request: unknown = JSON.parse(readFileSync(join(root, DIVERGENT), 'utf8'))
  assert.ok(typeof request === 'object' && request && 'links' in request)
  assert.ok(Array.isArray(request.links))
  const links: { rule: string; record: string; digest: string }[] = request.links
  const [first, second] = links
  assert.ok(first && second)
  const replacement = { ...first, record: second.record, digest: second.digest }
  save(DIVERGENT, { ...request, links: [replacement, second] })
  register()

  const relinked = await exchangeCommand(root, DIVERGENT)
  assert.deepEqual(
    relinked.regressions.map(({ action }) => action),
    ['repeat-review'],
  )
  const [draft] = relinked.decisions
  assert.ok(draft)
  assert.ok(draft.item.derivedFrom.includes(second.record))
  assert.notEqual(draft.item.id, old.id)

  ingestKnowledge(root, grant, { items: [old, { ...decide(relinked, 'confirmed'), line: 2 }] })
  const answered = await exchangeCommand(root, DIVERGENT)
  assert.deepEqual(answered.decisions, [])
  assert.deepEqual(
    answered.regressions.map(({ action, source }) => [action, source.id]),
    [['keep-protection', draft.item.id]],
  )
})

test('a catalog ahead of the collection stops the exchange', async (t) => {
  const { root, save, apply } = operator(t)
  apply()
  const [product] = structuredClone(catalog.products)
  assert.ok(product)
  const sources = product.sources.map((item) =>
    item.id === 'contrato' ? { ...item, revision: '4' } : item,
  )
  save(CATALOG, { products: [{ ...product, sources }] })
  await assert.rejects(exchangeCommand(root, DIVERGENT), /Catalog differs/u)
})

test('a revoked exchange cannot return under a new source name', async (t) => {
  const { root, grant, apply, accept } = operator(t)
  apply()
  accept(await exchangeCommand(root, DIVERGENT))
  const [revoked] = grant.sources.filter((source) => source.endsWith('.evidence'))
  assert.ok(revoked)
  ingestKnowledge(root, grant, { items: [], revoked: [revoked] })
  const report = await exchangeCommand(root, CORRECTED)
  assert.deepEqual([report.status, report.material.reason], ['blocked', 'revoked-source'])
  assert.deepEqual(report.material.files, [])
})

test('without a grant or a source nothing is read or proposed as approved', async (t) => {
  const { root, save, grant, register, apply } = operator(t)
  save('scope.json', { ...grant, blind: true })
  rmSync(join(root, CATALOG))
  await assert.rejects(exchangeCommand(root, DIVERGENT), /Blind/u)
  register()
  apply()
  save('scope.json', { ...grant, sources: ['pareceres'] })
  const report = await exchangeCommand(root, DIVERGENT)
  assert.ok(report.criteria.every(({ state }) => state === 'unavailable'))
  assert.deepEqual(report.proposals, [])
  assert.equal(report.material.status, 'empty')
})

test('the public knowledge command imports the material that the exchange prints', async (t) => {
  const { root, save, grant, apply, register } = operator(t)
  apply()
  const { material } = await exchangeCommand(root, DIVERGENT)
  for (const { path, content } of material.files) save(path, content)
  const [product] = structuredClone(catalog.products)
  assert.ok(product)
  register()
  const sources = [...product.sources, ...material.catalogSources]
  save(CATALOG, { products: [{ ...product, sources }] })
  save('scope.json', { ...grant, sources: [...grant.sources, ...material.missingGrants] })
  const knowledge = async (action: string, ...args: string[]): Promise<unknown> => {
    const command = ['--import', 'tsx', 'scripts/knowledge.ts', action, root, 'scope.json', CATALOG]
    const { stdout } = await run(process.execPath, [...command, ...args], { windowsHide: true })
    return JSON.parse(stdout)
  }
  const proposed = await knowledge('preview')
  assert.ok(typeof proposed === 'object' && proposed && 'token' in proposed)
  const { token } = proposed
  assert.ok(typeof token === 'string')
  await knowledge('apply', token)
  const answers = await Promise.all(
    ['plan', 'investigate'].map((task) => knowledge('context', task, ENDPOINT)),
  )
  for (const answer of answers) {
    const found = JSON.stringify(answer)
    assert.match(found, /automacao-reservas\./u)
    assert.match(found, /"role":"observation"/u)
  }
})
