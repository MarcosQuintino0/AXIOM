import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { readKnowledge } from '../../src/context/knowledge/index.js'
import { applyPreview, preview } from '../../src/context/knowledge/onboarding.js'
import { searchKnowledge } from '../../src/modules/knowledge/index.js'
import { taskContext } from '../../src/modules/knowledge/task.js'

const domains = [
  {
    organization: 'north',
    product: 'sales',
    rule: 'Cancelar venda devolve o estoque.',
    exception: 'Venda faturada exige compensação.',
    question: 'Cancelar venda',
    exceptionTerm: 'faturada',
    claim: 'comissão',
    missing: 'vendedor',
  },
  {
    organization: 'south',
    product: 'sales',
    rule: 'Cancelar assinatura interrompe a renovação.',
    exception: 'Ciclo pago preserva o acesso.',
    question: 'Cancelar assinatura',
    exceptionTerm: 'pago',
    claim: 'carência',
    missing: 'mensalidade',
  },
  {
    organization: 'north',
    product: 'agenda',
    rule: 'Cancelar consulta abre a vaga.',
    exception: 'Fila ativa reserva a vaga.',
    question: 'Cancelar consulta',
    exceptionTerm: 'fila',
    claim: 'tolerância',
    missing: 'paciente',
  },
]
type Domain = (typeof domains)[number]

function register(root: string, domain: Domain) {
  const { organization, product, rule, exception, claim, question, missing } = domain
  const inputs = [
    ['manual', 'rule', rule + '\n' + exception + '\n@claim ' + claim + ' = 10'],
    ['memo', 'document', '@claim ' + claim + ' = 15'],
    ['change', 'ticket', question + ' em análise.'],
    ['implementation', 'code', missing + ' = true'],
  ] as const
  const sources = inputs.map(([id, kind, body]) => {
    const path = 'inputs/' + organization + '-' + product + '-' + id + '.txt'
    writeFileSync(join(root, path), body)
    return { id, kind, path, component: 'app', revision: 'r1' }
  })
  return { organization, product, version: '4.8', name: product, sources }
}

function selection(root: string, domain: Domain) {
  const { organization, product } = domain
  const grant = {
    organization,
    product,
    version: '4.8',
    sources: ['manual', 'memo', 'change', 'implementation'],
    blind: false,
    asOf: '2026-12-14',
  }
  const { token } = preview(root, grant, 'catalog.json')
  assert.ok(token)
  applyPreview(root, grant, 'catalog.json', token)
  return readKnowledge(root, grant)
}

function tasks(domain: Domain) {
  return [
    { text: domain.question, action: 'design-scenarios', first: 'manual' },
    { text: domain.exceptionTerm, action: 'check-observable-effects', first: 'manual' },
    { text: domain.claim, action: 'resolve-conflict', first: null },
    { text: domain.missing, action: 'verify-expectation', first: 'implementation' },
  ]
}

test('three isolated products keep rules, exceptions, conflicts and missing expectations distinct', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qa-pilot-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'inputs'))
  const products = domains.map((domain) => register(root, domain))
  writeFileSync(join(root, 'catalog.json'), JSON.stringify({ products }))
  for (const domain of domains) {
    const view = selection(root, domain)
    for (const [index, { text, action, first }] of tasks(domain).entries()) {
      const task = index % 2 === 0 ? 'plan' : 'investigate'
      const query = { text }
      const current = () => searchKnowledge(view, query)
      const proposed = () => taskContext(view, task, query)
      const { base, result } =
        index % 2 === 0
          ? { base: current(), result: proposed() }
          : { result: proposed(), base: current() }
      assert.equal(result.nextAction, action)
      assert.deepEqual(
        result.hits.map((hit) => hit.id).sort(),
        base.hits.map((hit) => hit.id).sort(),
      )
      if (first) assert.equal(result.hits[0]?.source, first)
      else assert.equal(result.conflicts.length, 1)
      for (const hit of result.hits)
        assert.ok(
          hit.origin.startsWith('inputs/' + domain.organization + '-' + domain.product + '-'),
        )
      t.diagnostic(
        JSON.stringify({
          product: domain.organization + '/' + domain.product,
          text,
          first,
          previous: base.hits[0]?.source,
          selected: result.hits[0]?.source,
          action,
          chars: [base.usedChars, result.usedChars],
        }),
      )
    }
  }
})
