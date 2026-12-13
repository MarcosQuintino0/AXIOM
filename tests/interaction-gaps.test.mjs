import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addObservation, interaction } from '../src/modules/interactions.mjs'

function fixture() {
  const groups = new Map()
  let counter = 0
  return {
    observe(body, { passed = true, path = ['body', 'total'], context, ...request } = {}) {
      const ref = { run: `E${++counter}`, step: 1 }
      addObservation(groups, { method: 'POST', url: '/operation', body, ...request }, path, ref, passed, context)
      return ref
    },
    suggestion: () => interaction(groups),
  }
}

test('combina a presença de uma opção aninhada com outra variação verificada', () => {
  const { observe, suggestion } = fixture()
  const base = observe({ rows: [{ amount: 1 }], preferences: {} })
  const option = observe({ preferences: { privateOption: 'secret-value' }, rows: [{ amount: 1 }] })
  const amount = observe({ rows: [{ amount: 2 }], preferences: {} })
  assert.deepEqual(suggestion()?.base, base)
  assert.deepEqual(suggestion()?.variants, [option, amount])
  assert.doesNotMatch(JSON.stringify(suggestion()), /privateOption|secret-value|amount|\/operation/)
})

test('combina duas ausências verificadas, distinguindo null de campo ausente', () => {
  const { observe, suggestion } = fixture()
  const base = observe({ option: null, other: true })
  const withoutOption = observe({ other: true })
  const withoutOther = observe({ option: null })
  assert.deepEqual(suggestion()?.base, base)
  assert.deepEqual(suggestion()?.variants, [withoutOption, withoutOther])
  observe({})
  assert.equal(suggestion(), undefined)
})

test('presença de chave em um objeto dentro de uma coleção pode ser uma variação', () => {
  const { observe, suggestion } = fixture()
  const base = observe({ rows: [{ amount: 1 }] })
  const option = observe({ rows: [{ amount: 1, extra: true }] })
  const amount = observe({ rows: [{ amount: 2 }] })
  assert.deepEqual(suggestion()?.base, base)
  assert.deepEqual(suggestion()?.variants, [option, amount])
})

test('falha não serve como variação isolada e combinação já observada não volta como sugestão', () => {
  const { observe, suggestion } = fixture()
  observe({ amount: 1 })
  observe({ amount: 1, option: 'original' }, { passed: false })
  const option = observe({ amount: 1, option: 'alternative' })
  const amount = observe({ amount: 2 })
  assert.deepEqual(suggestion()?.variants, [option, amount])
  observe({ option: 'alternative', amount: 2 }, { passed: false })
  assert.equal(suggestion(), undefined)
  observe({ option: 'original', amount: 1 })
  assert.equal(suggestion(), undefined)
})

test('só cruza observações com transporte, ponto observado e contexto equivalentes', () => {
  const { observe, suggestion } = fixture()
  const context = { context: 'main-context', query: { unit: 'same' }, pathSegments: ['same'] }
  const base = observe({ amount: 1 }, context)
  const amount = observe({ amount: 2 }, context)
  const option = { amount: 1, extra: true }
  for (const difference of [
    { method: 'PUT' }, { url: '/different' }, { query: { unit: 'different' } },
    { pathSegments: ['different'] }, { path: ['body', 'different'] },
    { format: 'csv' }, { context: 'different-context' },
  ]) {
    observe(option, { ...context, ...difference })
    assert.equal(suggestion(), undefined)
  }
  const matching = observe(option, { ...context, format: 'json' })
  assert.deepEqual(suggestion()?.base, base)
  assert.deepEqual(suggestion()?.variants, [amount, matching])
})

test('ignora contextos de transporte dependentes de uma observação não resolvida', () => {
  for (const request of [{ query: { unit: { ref: 'prior' } } }, { pathSegments: [{ ref: 'prior' }] }, { resolveRefs: true }]) {
    const { observe, suggestion } = fixture()
    observe({ amount: 1, extra: false }, request)
    observe({ amount: 2, extra: false }, request)
    observe({ amount: 1, extra: true }, request)
    assert.equal(suggestion(), undefined)
  }
})

test('ignora alterações em dois campos, tamanhos diferentes e caminhos sobrepostos', () => {
  for (const [base, first, second] of [
    [{ amount: 1 }, { amount: 1, x: true, y: false }, { amount: 2 }],
    [{ amount: 1 }, { amount: 2, option: true }, { amount: 3 }],
    [{ amount: 1, rows: [1] }, { amount: 1, rows: [1, 2] }, { amount: 2, rows: [1] }],
    [{ options: { amount: 1 } }, {}, { options: { amount: 2 } }],
    [{ amount: 1, option: {} }, { amount: 1, option: [] }, { amount: 2, option: {} }],
  ]) {
    const { observe, suggestion } = fixture()
    for (const row of [base, first, second]) observe(row)
    assert.equal(suggestion(), undefined)
  }
})

test('diferentes layouts numerosos não impedem comparar três observações de layout idêntico', () => {
  const { observe, suggestion } = fixture()
  for (let i = 0; i < 65; i++) observe({ [i]: 'unrelated', marker: true })
  const base = observe({ amount: 1, flag: false })
  const amount = observe({ amount: 2, flag: false })
  const flag = observe({ amount: 1, flag: true })
  assert.deepEqual(suggestion()?.base, base)
  assert.deepEqual(suggestion()?.variants, [amount, flag])
})

test('ignora combinações que ultrapassariam o tamanho do corpo ou o número de folhas observáveis', () => {
  for (const value of ['v'.repeat(2100), Array(25).fill(1)]) {
    const { observe, suggestion } = fixture()
    observe({})
    observe({ first: value })
    observe({ second: value })
    assert.equal(suggestion(), undefined)
  }
})
