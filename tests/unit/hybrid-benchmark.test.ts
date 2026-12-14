import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import {
  ingestKnowledge,
  type KnowledgeItem,
  type KnowledgeScope,
  type KnowledgeView,
  readKnowledge,
} from '../../src/context/knowledge/index.js'
import { searchKnowledge } from '../../src/modules/knowledge/index.js'

const mission: KnowledgeScope = {
  organization: 'aurora',
  product: 'gestao',
  version: '2',
  asOf: '2026-12-14',
  sources: ['manual', 'testes', 'termos', 'financeiro'],
  blind: false,
}
function item(id: string, text: string, fields: Partial<KnowledgeItem> = {}): KnowledgeItem {
  return {
    id,
    source: 'manual',
    kind: 'document',
    version: mission.version,
    line: 1,
    origin: id + '.md',
    text,
    ...fields,
  }
}

// Synthetic development set hybrid-v1. Changes to labels or examples require a new version.
const corpus = [
  item('glossary', 'Sinônimo financeiro', {
    source: 'termos',
    claim: { key: 'term:desfazer pagamento', value: 'estorno' },
  }),
  item('levels', 'Termos de cadastro', {
    source: 'termos',
    claim: { key: 'term:mudança de faixa', value: 'reenquadramento' },
  }),
  item('refund', 'Estorno integral permitido antes da liquidação.', {
    source: 'financeiro',
    kind: 'rule',
  }),
  item('installments', 'Pagamento por parcelamento mensal.'),
  item('coupon', 'Bloqueio do cupom na segunda compra.'),
  item('credit', 'Crédito retido até o fechamento.', {
    source: 'testes',
    kind: 'test',
    derivedFrom: ['coupon'],
  }),
  item('commission', 'Repasse do vendedor inclui frete.', {
    kind: 'rule',
    claim: { key: 'taxa', value: '5%' },
  }),
  item('memo', 'Executar cálculo após deduções.', {
    kind: 'release',
    source: 'financeiro',
    claim: { key: 'taxa', value: '4%' },
  }),
  item('stock', 'Estoque mínimo por endereço.'),
  item('inventory', 'Estoque reservado no depósito central.'),
  item('category', 'Reenquadramento anual automático.'),
  item('interest', 'Juros compostos no fechamento.'),
  item('expired', 'Cobrança obsoleta.', { validTo: '2026-12-13' }),
  item('future', 'Anuidade futura.', { validFrom: '2027-01-01' }),
]

const cases = [
  { text: 'desfazer pagamento', expected: ['refund'] },
  { text: 'bloqueio do cupom', expected: ['coupon', 'credit'] },
  { text: 'crédito retido', expected: ['credit', 'coupon'] },
  { text: 'repasse do vendedor', expected: ['commission', 'memo'] },
  { text: 'estoque mínimo', expected: ['stock'] },
  { text: 'mudança de faixa', expected: ['category'] },
  { text: 'parcelamento mensal', expected: ['installments'] },
  { text: 'juros compostos', expected: ['interest'] },
]

function temporary(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-hybrid-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  return root
}

function benchmark(view: KnowledgeView, mode: 'lexical' | 'hybrid', questions = cases) {
  const rows = questions.map(({ text, expected }) => {
    const result = searchKnowledge(view, { text, mode, limit: 2, maxChars: 6000 })
    const observed = result.hits.map((hit) => hit.id)
    const correct = observed.filter((id) => expected.includes(id)).length
    return { text, observed, correct, relevant: expected.length, used: result.usedChars }
  })
  const totals = rows.reduce(
    (summary, row) => ({
      correct: summary.correct + row.correct,
      returned: summary.returned + row.observed.length,
      relevant: summary.relevant + row.relevant,
      used: summary.used + row.used,
    }),
    { correct: 0, relevant: 0, returned: 0, used: 0 },
  )
  return {
    rows,
    ...totals,
    recall: totals.correct / totals.relevant,
    precision: totals.returned ? totals.correct / totals.returned : null,
    precisionAtTwo: totals.correct / (2 * rows.length),
  }
}

test('hybrid-v1 compares the same top two slots and eligible labels with lexical retrieval', (t) => {
  const view = ingestKnowledge(temporary(t), mission, { items: corpus })
  const lexical = benchmark(view, 'lexical')
  const hybrid = benchmark(view, 'hybrid')
  t.diagnostic(JSON.stringify({ lexical, hybrid }))
  assert.equal(hybrid.relevant, 11)
  assert.ok(hybrid.recall > lexical.recall)
  assert.ok(
    hybrid.precision !== null && lexical.precision !== null && hybrid.precision > lexical.precision,
  )
  assert.ok(hybrid.precisionAtTwo > lexical.precisionAtTwo)
  compareReport('hybrid-v1', cases, lexical, hybrid)
})

function compareReport(
  version: string,
  questions: typeof cases,
  lexical: ReturnType<typeof benchmark>,
  hybrid: ReturnType<typeof benchmark>,
) {
  const report = readFileSync(
    new URL('../../evals/results/consulta-hibrida.md', import.meta.url),
    'utf8',
  )
  for (const [mode, metrics] of Object.entries({ lexical, hybrid })) {
    const row = [
      version,
      mode,
      metrics.correct,
      metrics.relevant,
      metrics.returned,
      metrics.used,
    ].join(' | ')
    assert.ok(
      report.includes('| ' + row + ' |'),
      'Update the measured result in the evaluation report: ' + row,
    )
    const rates = [metrics.recall, metrics.precision, metrics.precisionAtTwo].map((value) =>
      value === null ? '—' : (100 * value).toFixed(2).replace('.', ',') + '%',
    )
    assert.ok(
      report.includes('| ' + [version, mode, ...rates].join(' | ') + ' |'),
      'Update the rates: ' + rates.join(', '),
    )
  }
  for (const [index, entry] of questions.entries()) {
    const ids = (values: string[] = []) => values.join(', ') || '—'
    const row = [
      entry.text,
      ids(entry.expected),
      ids(lexical.rows[index]?.observed),
      ids(hybrid.rows[index]?.observed),
    ].join(' | ')
    assert.ok(report.includes('| ' + row + ' |'), 'Update the measured retrievals: ' + row)
  }
}

test('challenge-v1 measures missing terminology and irrelevant neighbors separately', (t) => {
  const view = ingestKnowledge(temporary(t), mission, { items: corpus })
  const questions = [
    { text: 'cancelar recebimento', expected: ['refund'] },
    { text: 'segunda compra', expected: ['coupon'] },
  ]
  const lexical = benchmark(view, 'lexical', questions)
  const hybrid = benchmark(view, 'hybrid', questions)
  t.diagnostic(JSON.stringify({ lexical, hybrid }))
  assert.deepEqual(lexical.rows[0]?.observed, [])
  assert.deepEqual(hybrid.rows[0]?.observed, [])
  assert.equal(lexical.precision, 1)
  assert.equal(hybrid.precision, 0.5)
  assert.equal(hybrid.recall, 0.5)
  assert.equal(lexical.recall, 0.5)
  compareReport('challenge-v1', questions, lexical, hybrid)
})

test('hybrid-v1 keeps private terminology and derived knowledge inside the authorized view', (t) => {
  const root = temporary(t)
  ingestKnowledge(root, mission, { items: corpus })
  const otherProduct = { ...mission, product: 'clinica' }
  const otherOrganization = { ...mission, organization: 'horizonte' }
  for (const scope of [otherProduct, otherOrganization]) {
    ingestKnowledge(root, scope, {
      items: [item('refund', 'Estorno local com uma regra exclusiva.')],
    })
  }
  const controls: [KnowledgeScope, string][] = [
    [otherProduct, 'desfazer pagamento'],
    [otherOrganization, 'desfazer pagamento'],
    [mission, 'exclusiva'],
    [{ ...mission, version: '1' }, 'estorno'],
    [{ ...mission, sources: ['financeiro'] }, 'desfazer pagamento'],
    [{ ...mission, sources: ['testes'] }, 'crédito retido'],
    [mission, 'obsoleta'],
    [mission, 'anuidade'],
    [mission, 'inexistente'],
  ]
  for (const [scope, text] of controls) {
    const view = readKnowledge(root, scope)
    for (const mode of ['lexical', 'hybrid'] as const) {
      const result = searchKnowledge(view, { text, mode })
      assert.equal(result.context, '', scope.product + ' ' + text)
      assert.deepEqual(result.hits, [])
    }
  }
  assert.throws(() => readKnowledge(root, { ...mission, blind: true }), /blind/i)
  const unavailable = ingestKnowledge(root, mission, { items: [], unavailable: ['manual'] })
  assert.equal(searchKnowledge(unavailable, { text: 'crédito retido' }).hits.length, 0)
  const revoked = ingestKnowledge(root, mission, { items: [], revoked: ['financeiro'] })
  assert.equal(searchKnowledge(revoked, { text: 'estorno' }).hits.length, 0)
})
