import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { readPlan } from '../../src/modules/automation/web/plan.js'
import { fingerprints } from '../../src/modules/automation/web/prove/fingerprint.js'
import {
  caseHashes,
  forget,
  ownReasons,
  recall,
  remember,
} from '../../src/modules/automation/web/prove/memory.js'
import { CASE, planText, put, webSuite } from '../support/web-suite.js'

const IDS = ['IT-01', 'IT-02', 'IT-03']
const SPEC = 'tests/itens/salvar.spec.ts'

const TESTS = `import { expect, test } from '../../suporte/teste.ts'

const NOMES = [
  { codigo: '@IT-03', nome: 'longo' },
]

test.describe('Itens', () => {
  test('deve salvar', { tag: '@IT-01' }, async ({ telaDeItens }) => {
    await telaDeItens.salvar('Ana')
    await expect(telaDeItens.aviso).toBeVisible()
  })

  test('deve excluir', { tag: '@IT-02' }, async ({ telaDeItens }) => {
    await telaDeItens.excluir('Ana')
  })

  for (const { codigo, nome } of NOMES) {
    test(\`deve filtrar por \${nome}\`, { tag: codigo }, async ({ filtro }) => {
      await filtro.aplicar(nome)
    })
  }
})
`

const SCREEN = `export class TelaDeItens {
  readonly page: Page
  constructor(page: Page) {
    this.page = page
  }
  get aviso() {
    return this.page.getByRole('status')
  }
  async salvar(nome: string) {
    await this.preencher(nome)
  }
  async excluir(nome: string) {
    await this.page.getByText(nome).click()
  }
  private async preencher(nome: string) {
    await this.page.getByLabel('Nome').fill(nome)
  }
}
`

const FIXTURES = `import { test as base } from '@playwright/test'
import { TelaDeItens } from '../telas/tela-de-itens.ts'

export const test = base.extend({
  registro: [async ({}, usar) => usar(), { auto: true }],
  telaDeItens: async ({ page }, usar) => usar(new TelaDeItens(page)),
  filtro: async ({ page }, usar) => usar(new Filtro(page)),
})
`

function project(context: TestContext) {
  const { suite } = webSuite(context)
  put(suite, SPEC, TESTS)
  put(suite, 'telas/tela-de-itens.ts', SCREEN)
  put(suite, 'suporte/teste.ts', FIXTURES)
  put(suite, 'tools/plano.json', planText({ cases: IDS.map((id) => ({ ...CASE, id })) }))
  return suite
}

/** Cases whose fingerprint changes with one replacement in one file. */
function touched(context: TestContext, file: string, from: string, to: string) {
  const suite = project(context)
  const before = fingerprints(suite)
  assert.deepEqual([...before.keys()].sort(), IDS)
  const text = readFileSync(join(suite, file), 'utf8')
  assert.ok(text.includes(from), from)
  put(suite, file, text.replace(from, to))
  const after = fingerprints(suite)
  return IDS.filter((id) => before.get(id) !== after.get(id))
}

const changes: [string, string, string, string, string[]][] = [
  ['the body of one test', SPEC, "excluir('Ana')", "excluir('Bia')", ['IT-02']],
  [
    'a comment',
    SPEC,
    "    await telaDeItens.excluir('Ana')",
    "// Ação\nawait telaDeItens.excluir('Ana')",
    [],
  ],
  [
    'a new neighbor',
    SPEC,
    "  test('deve excluir'",
    "  test('deve ver', { tag: '@IT-04' }, f)\n\n  test('deve excluir'",
    [],
  ],
  [
    'what every test of the file shares',
    SPEC,
    "test.describe('Itens', () => {",
    "test.describe('Itens', () => {\n  test.use({ locale: 'pt-BR' })",
    IDS,
  ],
  ['a row of the list', SPEC, "nome: 'longo'", "nome: 'curto'", IDS],
  [
    'a method that another one calls',
    'telas/tela-de-itens.ts',
    "getByLabel('Nome')",
    "getByLabel('Nome:')",
    ['IT-01'],
  ],
  ['a method of one test', 'telas/tela-de-itens.ts', '.click()', '.dblclick()', ['IT-02']],
  [
    'a new method',
    'telas/tela-de-itens.ts',
    '  get aviso',
    '  get total() { return 1 }\n  get aviso',
    [],
  ],
  [
    'the constructor',
    'telas/tela-de-itens.ts',
    'this.page = page',
    'this.page = page.x',
    ['IT-01', 'IT-02'],
  ],
  ['one fixture', 'suporte/teste.ts', 'new Filtro(page)', 'new Filtro(page, 1)', ['IT-03']],
  [
    'an automatic fixture',
    'suporte/teste.ts',
    'async ({}, usar) => usar()',
    'async ({}, usar) => usar(1)',
    IDS,
  ],
  ['the settings', 'playwright.config.ts', 'defineConfig', 'defineConfig /* */', IDS],
]

for (const [name, file, from, to, expected] of changes) {
  test(`changing ${name} asks for a new proof of ${expected.join(', ') || 'nothing'}`, (context) => {
    assert.deepEqual(touched(context, file, from, to), expected)
  })
}

const proofOf = (id: string) => ({ id, attacks: [], omitted: [], relies: [] })
const reason = (codigo: string, casos: string[]) => ({ codigo, casos, correcao: '' })

test('only healthy cases keep their proof, and a note in the plan does not lose it', (context) => {
  const suite = project(context)
  const hashes = () => caseHashes(suite, readPlan(suite))
  const run = { ids: IDS, proofs: IDS.map(proofOf), limit: 8 }
  assert.equal(recall(suite, hashes(), 8).size, 0)
  const reasons = [reason('teste-nao-acusa', ['IT-02']), reason('critico-sem-deteccao', ['IT-01'])]
  remember(suite, hashes(), { ...run, reasons })
  assert.deepEqual([...recall(suite, hashes(), 8).keys()], ['IT-01', 'IT-03'])
  const cases = IDS.map((id) => ({ ...CASE, id }))
  const accepted = [{ casos: ['IT-01'], sabotagens: ['nao-grava'], motivo: 'sem leitura' }]
  put(suite, 'tools/plano.json', planText({ cases, accepted }))
  assert.deepEqual([...recall(suite, hashes(), 8).keys()], ['IT-01', 'IT-03'])
  const defects = [{ id: 'D1', casos: ['IT-01'], esperado: 'a', observado: 'b' }]
  put(suite, 'tools/plano.json', planText({ cases, defects }))
  assert.deepEqual([...recall(suite, hashes(), 8).keys()], ['IT-03'])
})

test('a run that broke as a whole leaves the kept proofs alone', (context) => {
  const suite = project(context)
  const hashes = caseHashes(suite, readPlan(suite))
  remember(suite, hashes, { ids: IDS, limit: 8, proofs: [], reasons: [] })
  remember(suite, hashes, {
    ids: IDS,
    limit: 8,
    proofs: [],
    reasons: [reason('execucao-falhou', [])],
  })
  assert.equal(recall(suite, hashes, 8).size, 3)
})

test('what depends on the other tests is left to the whole suite', () => {
  const own = reason('teste-nao-acusa', ['IT-01'])
  assert.deepEqual(ownReasons([reason('critico-sem-deteccao', ['IT-01']), own]), [own])
})

test('a proof that left points out does not answer for a larger limit, nor for a case that failed', (context) => {
  const suite = project(context)
  const hashes = caseHashes(suite, readPlan(suite))
  const proofs = [{ ...proofOf('IT-01'), omitted: ['campo:nome'] }, proofOf('IT-02')]
  remember(suite, hashes, { ids: IDS, limit: 8, proofs, reasons: [] })
  assert.deepEqual([...recall(suite, hashes, 8).keys()], IDS)
  assert.deepEqual([...recall(suite, hashes, 20).keys()], ['IT-02', 'IT-03'])
  forget(suite, ['IT-02'])
  assert.deepEqual([...recall(suite, hashes, 8).keys()], ['IT-01', 'IT-03'])
})

test('renamed, default and chained code and the tested address ask for a new proof', (context) => {
  const suite = project(context)
  put(suite, 'dados/item.ts', 'export function criar() {\n  return 1\n}\n')
  put(suite, 'dados/lote.ts', 'export default function montar() {\n  return 1\n}\n')
  put(suite, 'tests/apoio.ts', 'export const prazo = 1\n')
  const imports = `import { criar as criarItem } from '../../dados/item.ts'
import lote from '../../dados/lote.ts'
import { prazo } from '../apoio.ts'
`
  const body = "await telaDeItens.excluir('Ana')"
  put(suite, SPEC, imports + TESTS.replace(body, `criarItem(lote(prazo))\n    ${body}`))
  const chained = FIXTURES.replace('base.extend({', 'base.extend({ filtro: 1 }).extend({')
  put(suite, 'suporte/teste.ts', chained)
  let before = fingerprints(suite)
  const touch = (file: string, from: string, to: string) => {
    const path = join(suite, file)
    put(suite, file, readFileSync(path, 'utf8').replace(from, to))
    const after = fingerprints(suite)
    const changed = IDS.filter((id) => before.get(id) !== after.get(id))
    before = after
    return changed
  }
  assert.deepEqual(touch('dados/item.ts', 'return 1', 'return 2'), ['IT-02'])
  assert.deepEqual(touch('dados/lote.ts', 'return 1', 'return 2'), ['IT-02'])
  assert.deepEqual(touch('tests/apoio.ts', 'prazo = 1', 'prazo = 2'), ['IT-02'])
  assert.deepEqual(touch('suporte/teste.ts', 'filtro: 1', 'filtro: 2'), ['IT-03'])
  put(suite, '.env', 'QA_BASE_URL=http://127.0.0.1:1\nQA_SENHA=a\n')
  assert.deepEqual(touch('.env', ':1', ':2'), IDS)
  assert.deepEqual(touch('.env', 'QA_SENHA=a', 'QA_SENHA=b'), [])
})
