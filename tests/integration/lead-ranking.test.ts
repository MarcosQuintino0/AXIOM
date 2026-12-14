import { present } from '../support/fixtures.js'
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { findLeads } from '../../src/modules/leads.js'
import type { Priority } from '../../src/modules/planning-types.js'

function fixture(
  t: TestContext,
  files: Record<string, string>,
  operations: { name: string; priority?: Priority }[],
) {
  const root = mkdtempSync(join(tmpdir(), 'qa-branches-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const [name, content] of Object.entries(files)) writeFileSync(join(root, name), content)
  return {
    root,
    mission: { sources: Object.keys(files) },
    state: {
      operations: operations.map((operation) => ({
        area: 'API',
        priority: 'medium' as const,
        ...operation,
      })),
    },
  }
}

test('distinguishes same-named methods by module and recognizes qualified mentions in tests', async (t) => {
  const files = Object.fromEntries(
    Array.from({ length: 35 }, (_, i) => [
      'outro' + i + '.js',
      'buscar(n) { return Math.round(n) }',
    ]),
  )
  const ctx = fixture(
    t,
    {
      ...files,
      'carrinho.js': 'class Carrinho {\n buscar(n) {\n if (n > 1) return n\n }\n}',
      'saldo.js': 'class Saldo {\n buscar(n) { return Math.floor(n) }\n}',
      'unit.test.js': 'expect(Outro.buscar(n))\nexpect(Saldo.buscar(n))',
    },
    [{ name: 'Carrinho.buscar' }, { name: 'Saldo.buscar' }, { name: 'Conta.buscar' }],
  )
  const leads = await findLeads(ctx)
  const cart = leads.find((l) => l.operation === 'Carrinho.buscar')
  const balance = leads.find((l) => l.operation === 'Saldo.buscar')
  assert.equal(leads.length, 2)
  assert.equal(present(cart).file, 'carrinho.js')
  assert.equal(present(cart?.definition).line, 2)
  assert.equal(present(cart).testRef, undefined)
  assert.equal(present(balance).file, 'saldo.js')
  assert.equal(present(balance?.testRef).line, 2)
})

test('prefers a decision with combined options over the first await and identifies the authorized test', async (t) => {
  const ctx = fixture(
    t,
    {
      'frete.ts':
        'await carregar()\nconst base = Math.round(valor)\nif (especial && peso >= 5) return calcular(privado)',
      'frete.test.ts': '// frete()\nexpect(frete(2)).toEqual(10)',
      'ignorado.spec.ts': 'frete(privado)',
    },
    [{ name: 'frete' }],
  )
  ctx.mission.sources.pop()
  const [lead] = await findLeads(ctx)
  assert.equal(present(lead).line, 3)
  assert.deepEqual(present(lead).testRef, { file: 'frete.test.ts', line: 2 })
  assert.equal(present(lead?.other).line, 2)
  assert.doesNotMatch(JSON.stringify(lead), /privado|calcular|ignorado/)
})

test('prioritizes the highest-risk operation even at the end of the list and avoids matching substrings', async (t) => {
  const files = Object.fromEntries(
    Array.from({ length: 40 }, (_, i) => ['base' + i + '.js', 'return Math.round(x)']),
  )
  files['preco.js'] = 'return Math.floor(x)'
  files['base0.test.js'] = 'subtotal(x)'
  const ops = Array.from({ length: 40 }, (_, i) => ({
    name: 'base' + i,
    priority: 'medium' as const,
  }))
  const ctx = fixture(t, files, [...ops, { name: 'preco', priority: 'high' }])
  const leads = await findLeads(ctx)
  assert.equal(present(leads[0]).operation, 'preco')
  assert.equal(leads.length, 12)
  const other = fixture(t, { 'modulo.js': 'function subtotal(x) { return Math.round(x) }' }, [
    { name: 'total' },
  ])
  assert.deepEqual(await findLeads(other), [])
})

test('a test reference grants no coverage and missing code yields no fabricated leads', async (t) => {
  const ctx = fixture(t, { 'total.test.js': 'expect(total(Math.floor(x))).toEqual(3)' }, [
    { name: 'total' },
  ])
  assert.deepEqual(await findLeads(ctx), [])
  assert.deepEqual(Object.keys(ctx.state), ['operations'])
})

test('prefers the two-parameter definition over a consumer with a complex conditional', async (t) => {
  const ctx = fixture(
    t,
    {
      'tela.js': 'const r = cotar(valor)\nif (r && r.preco > 0) return r',
      'regras.js':
        'api.cotar = function(valor, opcao) {\n  const v = Number(valor)\n  if (opcao) return Math.floor(v)\n}',
    },
    [{ name: 'cotar' }],
  )
  const [lead] = await findLeads(ctx)
  assert.equal(present(lead).file, 'regras.js')
  assert.equal(present(lead).line, 3)
  assert.deepEqual(present(lead).definition, { line: 1, parameters: 2 })
  assert.doesNotMatch(JSON.stringify(lead), /valor, opcao/)
})

test('finds a same-named module at the end of the list and stops at the next function', async (t) => {
  const files = Object.fromEntries(
    Array.from({ length: 40 }, (_, i) => ['extra' + i + '.js', 'export const msg = 1']),
  )
  const ctx = fixture(t, files, [{ name: 'frete' }])
  mkdirSync(join(ctx.root, 'frete'))
  writeFileSync(
    join(ctx.root, 'frete/index.js'),
    'export function frete(x) {\nif (x) return 1\n}\nfunction vizinha(b){\nif (b && b > 3) return b\n}',
  )
  ctx.mission.sources.push('frete/index.js')
  const [lead] = await findLeads(ctx)
  assert.equal(present(lead).line, 2)
  assert.equal(present(lead).other, undefined)
})
