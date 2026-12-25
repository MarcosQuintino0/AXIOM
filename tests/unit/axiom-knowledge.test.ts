import assert from 'node:assert/strict'
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { ingestKnowledge } from '../../src/context/knowledge/index.js'
import { readProductKnowledge } from '../../src/modules/axiom/knowledge-link.js'
import { titleOf } from '../../src/modules/axiom/knowledge-rules.js'
import type { Workspace } from '../../src/modules/axiom/workspace.js'
import { contents, item, knowledgeFixture, scopeFor, seedBase } from '../support/axiom-knowledge.js'
import { present } from '../support/fixtures.js'

function model(space: Workspace) {
  const reading = readProductKnowledge(space)
  assert.ok(reading.state === 'ready')
  return reading.model
}

const ruleIn = (space: Workspace, id: string) =>
  present(model(space).rules.find((rule) => rule.id === id))

test('expected, hypothesis and observed stay in separate fields', (t) => {
  const { home, space, entry, link } = knowledgeFixture(t)
  seedBase(home('loja'), scopeFor('loja'))
  link(entry('loja'))
  const loja = space('loja')
  const fee = ruleIn(loja, 'fee')
  assert.equal(fee.state, 'approved')
  assert.equal(fee.title, 'Reembolso é aceito em até trinta dias')
  assert.equal(fee.hypothesis, undefined)
  assert.equal(fee.reviewed, '2026-01-05')
  assert.deepEqual(
    fee.observed.map(({ text }) => text),
    ['A API recusou um reembolso no dia 31.'],
  )
  assert.doesNotMatch(present(fee.approved).text, /A API/)
  assert.equal(present(fee.approved).origin, 'rules.md · linha 1')
  const guess = ruleIn(loja, 'guess')
  assert.deepEqual([guess.state, guess.approved, guess.observed], ['hypothesis', undefined, []])
  assert.equal(present(guess.hypothesis).fromAi, undefined)
  assert.deepEqual(
    model(loja).rules.map(({ state }) => state),
    ['divergence', 'divergence', 'hypothesis', 'approved'],
  )
})

test('a refuted rule is no expected result and a different observation keeps the approval', (t) => {
  const { home, space, entry, link } = knowledgeFixture(t)
  seedBase(home('loja'), scopeFor('loja'))
  link(entry('loja'))
  const loja = space('loja')
  const old = ruleIn(loja, 'old')
  assert.deepEqual([old.state, old.approved], ['divergence', undefined])
  assert.deepEqual(old.contests, ['A política mudou.'])
  const freight = ruleIn(loja, 'freight')
  assert.equal(freight.state, 'divergence')
  assert.match(present(freight.approved).text, /Frete grátis/)
  assert.match(present(freight.observed[0]).text, /cobrou frete/)
})

test('rival rules of one claim leave no expected result', (t) => {
  const { home, space, entry, link } = knowledgeFixture(t)
  const path = home('loja')
  ingestKnowledge(path, scopeFor('loja'), {
    items: [
      item('one', 'rules', 'Prazo de trinta dias.', { claim: { key: 'window', value: '30' } }),
      item('two', 'proofs', 'Prazo de sessenta dias.', { claim: { key: 'window', value: '60' } }),
    ],
  })
  link(entry('loja'))
  for (const rule of model(space('loja')).rules) {
    assert.deepEqual([rule.state, rule.approved], ['divergence', undefined])
    assert.match(rule.contests.join(), /valores diferentes/)
  }
})

test('a refutation that lost its source blocks the rule without showing the review', (t) => {
  const { home, space, entry, link } = knowledgeFixture(t)
  const path = home('loja')
  seedBase(path, scopeFor('loja'))
  ingestKnowledge(path, scopeFor('loja'), { items: [], unavailable: ['audits'] })
  link(entry('loja'))
  const loja = space('loja')
  const old = ruleIn(loja, 'old')
  assert.deepEqual([old.state, old.blocked, old.approved], ['hypothesis', true, undefined])
  assert.deepEqual(old.contests, [])
  const audits = present(model(loja).sources.find(({ id }) => id === 'audits'))
  assert.deepEqual([audits.read, audits.reading], [false, 'Indisponível'])
  const extra = present(model(loja).sources.find(({ id }) => id === 'extra'))
  assert.deepEqual([extra.read, extra.reading], [false, 'Ausente'])
})

test('each product reads only its own base', (t) => {
  const { home, space, entry, link } = knowledgeFixture(t)
  seedBase(home('loja'), scopeFor('loja'))
  ingestKnowledge(home('banco'), scopeFor('banco'), {
    items: [item('limit', 'rules', 'O limite diário é de R$ 500.')],
  })
  link(entry('loja'), entry('banco'))
  assert.deepEqual(
    model(space('banco')).rules.map(({ id }) => id),
    ['limit'],
  )
  assert.ok(model(space('loja')).rules.every(({ id }) => id !== 'limit'))
})

test('organization names differing only by case are distinct even on Windows', (t) => {
  const { home, space, entry, link } = knowledgeFixture(t)
  home('loja')
  home('other', { ...scopeFor('loja'), organization: 'Acme' })
  link(entry('loja'), { ...entry('other'), product: 'loja', organization: 'Acme' })
  assert.equal(readProductKnowledge(space('loja')).state, 'ready')
  assert.equal(readProductKnowledge(space('other')).state, 'ready')
})

test('without a link there is nothing to read', (t) => {
  const { folder, home, space, entry, link } = knowledgeFixture(t)
  const loja = space('loja')
  assert.deepEqual(readProductKnowledge(loja), { state: 'unlinked' })
  home('banco')
  link(entry('banco'))
  assert.deepEqual(readProductKnowledge(loja), { state: 'unlinked' })
  delete loja.product
  assert.deepEqual(readProductKnowledge(loja), { state: 'unlinked' })
  assert.ok(existsSync(join(folder, 'knowledge.json')))
})

test('untrusted links are refused without telling any path', (t) => {
  const { root, folder, home, space, entry, link } = knowledgeFixture(t)
  const path = home('loja')
  seedBase(path, scopeFor('loja'))
  const loja = space('loja')
  const refused = () => assert.deepEqual(readProductKnowledge(loja), { state: 'failed' })
  const good = entry('loja')
  const banco = entry('banco', home('banco'))
  for (const entries of [
    [good, good],
    [good, { ...banco, home: path }],
    [good, { ...banco, product: 'loja' }],
    [{ ...good, home: 'loja' }],
    [{ ...good, home: path + '/' }],
    [{ ...good, home: join(root, 'absent') }],
    [{ ...good, extra: true }],
    [{ ...good, product: 'banco' }],
    [{ ...good, organization: 'other' }],
    [{ ...good, home: banco.home }],
  ]) {
    link(...entries)
    refused()
  }
  home('loja', { ...scopeFor('loja'), blind: true })
  link(good)
  refused()
  home('loja')
  writeFileSync(join(folder, 'knowledge.json'), ' '.repeat(65 * 1024))
  refused()
  writeFileSync(join(folder, 'knowledge.json'), '{')
  refused()
})

test('a home inside a registered repository, or around one, is refused', (t) => {
  const { root, home, space, entry, link } = knowledgeFixture(t)
  const path = home('loja')
  seedBase(path, scopeFor('loja'))
  link(entry('loja'))
  const inside = join(path, 'clone')
  mkdirSync(inside)
  const repository = { name: 'acme/api', host: 'github' as const, role: 'product' as const }
  for (const folder of [root, path, inside]) {
    const loja = space('loja', [{ ...repository, folder }])
    assert.deepEqual(readProductKnowledge(loja), { state: 'failed' })
  }
})

test('a linked home folder is refused', (t) => {
  const { root, home, space, entry, link } = knowledgeFixture(t)
  seedBase(home('loja'), scopeFor('loja'))
  const alias = join(root, 'alias')
  symlinkSync(join(root, 'loja'), alias, 'junction')
  link(entry('loja', alias))
  assert.deepEqual(readProductKnowledge(space('loja')), { state: 'failed' })
})

test('reading creates and changes nothing', (t) => {
  const { root, home, space, entry, link } = knowledgeFixture(t)
  const path = home('loja')
  link(entry('loja'))
  const loja = space('loja')
  const before = contents(root)
  assert.equal(model(loja).revision, 0)
  assert.deepEqual(contents(root), before)
  assert.equal(existsSync(join(path, '.qa')), false)
  seedBase(path, scopeFor('loja'))
  const seeded = contents(root)
  model(loja)
  assert.deepEqual(contents(root), seeded)
})

test('a title is the first short sentence, never with an ellipsis', () => {
  assert.equal(titleOf('---\nPrazo de 30 dias.'), 'Prazo de 30 dias')
  assert.equal(titleOf('## Prazo de 2.5 dias. Outra frase.'), 'Prazo de 2.5 dias')
  assert.equal(titleOf('- Primeira linha\nSegunda'), 'Primeira linha')
  const long = titleOf('palavra '.repeat(30))
  assert.ok(long.length <= 80)
  assert.match(long, /palavra$/)
})
