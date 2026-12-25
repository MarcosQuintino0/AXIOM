import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { checkActions } from '../../src/modules/automation/web/check/actions.js'
import { checkConditions } from '../../src/modules/automation/web/check/conditions.js'
import { checkSuite } from '../../src/modules/automation/web/check/index.js'
import { checkLocators } from '../../src/modules/automation/web/check/locators.js'
import { checkSources } from '../../src/modules/automation/web/check/sources.js'
import { checkStructure } from '../../src/modules/automation/web/check/structure.js'
import { checkWriting } from '../../src/modules/automation/web/check/writing.js'
import { createSuite } from '../../src/modules/automation/web/create.js'
import { suiteHash } from '../../src/modules/automation/web/files.js'
import { INVARIANTS } from '../../src/modules/automation/web/invariants.js'
import { type Plan, readPlan } from '../../src/modules/automation/web/plan.js'
import { writeRules } from '../../src/modules/automation/web/rules.js'
import {
  CASE,
  type PlanParts,
  planText,
  put,
  RULE,
  specText,
  webSuite,
} from '../support/web-suite.js'

const TITLE = 'deve mostrar o item salvo'
const passing = `  test('${TITLE}', { tag: '@IT-01' }, async ({ page }) => {
    // Preparação
    const nome = identidade().letras(8)
    await page.goto('/')

    // Ação
    await page.getByRole('textbox', { name: 'Nome' }).fill(nome)

    // Validação
    await expect(page.getByRole('cell', { name: nome })).toBeVisible()
  })`

function valid(context: Parameters<typeof webSuite>[0]) {
  const project = webSuite(context)
  put(project.suite, 'tests/itens/salvar.spec.ts', specText(passing))
  return project
}

const codes = (suite: string) => checkSuite(suite).achados.map(({ codigo }) => codigo)

test('a complete suite has no blocker', (context) => {
  const { suite } = valid(context)
  // Without a case for server failures, the only finding is a reminder that does not block.
  assert.deepEqual(codes(suite), ['sem-caso-de-falha'])
  assert.equal(checkSuite(suite).status, 'liberado')
})

const second = { ...CASE, id: 'IT-02', risco: 'comum' }

const planCases: [string, PlanParts, PlanParts][] = [
  [
    'plano-invalido',
    { cases: [{ ...CASE, tipo: 'qualquer' }] },
    { cases: [{ ...CASE, tipo: 'estado' }] },
  ],
  ['fonte-inexistente', { rules: [{ ...RULE, fonte: 'F9' }] }, {}],
  [
    'trecho-ausente',
    { rules: [{ ...RULE, trecho: 'uma regra que ninguém escreveu' }] },
    { rules: [{ ...RULE, trecho: 'Ao salvar, o item aparece na lista' }] },
  ],
  ['trecho-ausente', { rules: [{ ...RULE, trecho: 'na lista' }] }, {}],
  ['caso-sem-teste', { cases: [CASE, second] }, {}],
  [
    'teste-sem-caso',
    { cases: [{ ...CASE, id: 'IT-09' }] },
    {
      cases: [CASE],
      questions: [{ id: 'P1', duvida: 'Há limite?', impacto: 'nenhum', casosQueMudam: [] }],
    },
  ],
  ['id-repetido', { rules: [RULE, RULE] }, {}],
  [
    'regra-sem-caso',
    { rules: [RULE, { ...RULE, id: 'IT-R2' }] },
    { rules: [RULE, { ...RULE, id: 'IT-R2' }], skipped: [{ regra: 'IT-R2', motivo: 'manual' }] },
  ],
  [
    'regra-sem-caso',
    { rules: [RULE, { ...RULE, id: 'IT-R2' }] },
    {
      rules: [RULE, { ...RULE, id: 'IT-R2' }],
      questions: [{ id: 'P1', duvida: 'IT-R2 vale?', impacto: 'sem teste', casosQueMudam: [] }],
    },
  ],
  [
    'regra-sem-caso',
    {
      rules: [RULE, { ...RULE, id: 'IT-R2' }],
      questions: [{ id: 'P1', duvida: 'IT-R20 vale?', impacto: 'sem teste', casosQueMudam: [] }],
    },
    {
      rules: [RULE, { ...RULE, id: 'IT-R2' }],
      questions: [{ id: 'P1', duvida: 'E o (IT-R2)?', impacto: 'sem teste', casosQueMudam: [] }],
    },
  ],
  [
    'regra-desconhecida',
    { cases: [{ ...CASE, regra: 'INV-NADA' }] },
    { rules: [], cases: [{ ...CASE, regra: 'INV-GRAVA' }] },
  ],
  [
    'invariante-insuficiente',
    { rules: [], cases: [{ ...CASE, regra: 'INV-GRAVA', tipo: 'limite' }] },
    { rules: [], cases: [{ ...CASE, regra: 'INV-GRAVA' }] },
  ],
  [
    'sem-caso-de-falha',
    {},
    { cases: [{ ...CASE, regra: 'INV-ERRO' }], skipped: [{ regra: RULE.id, motivo: 'manual' }] },
  ],
  [
    'pergunta-suposta',
    { questions: [{ id: 'P1', duvida: 'E inativo?', impacto: 'a', casosQueMudam: ['IT-01'] }] },
    { questions: [{ id: 'P1', duvida: 'E inativo?', impacto: 'a', casosQueMudam: [] }] },
  ],
  ['caso-critico-ausente', { cases: [{ ...CASE, risco: 'comum' }] }, {}],
  [
    'defeito-sem-caso',
    { defects: [{ id: 'D1', casos: ['IT-07'], esperado: 'a', observado: 'b' }] },
    { defects: [{ id: 'D1', casos: ['IT-01'], esperado: 'a', observado: 'b' }] },
  ],
]

for (const [code, broken, neighbor] of planCases) {
  test(`the plan check reports ${code} and accepts the neighbor`, (context) => {
    const { suite } = valid(context)
    put(suite, 'tools/plano.json', planText(broken))
    assert.ok(codes(suite).includes(code), codes(suite).join())
    put(suite, 'tools/plano.json', planText(neighbor))
    assert.ok(!codes(suite).includes(code), codes(suite).join())
  })
}

test('code, screen output, API answers and files inside a product are never a source', (context) => {
  const { workspace, suite } = valid(context)
  const use = (arquivo: string) => {
    put(
      suite,
      'tools/plano.json',
      planText({ sources: [{ id: 'F1', tipo: 'documento', arquivo }] }),
    )
    return codes(suite).includes('fonte-e-codigo')
  }
  const quote = readFileSync(join(workspace, 'docs/regra.md'), 'utf8')
  put(workspace, 'docs/regra.ts', quote)
  put(workspace, 'docs/pagina.txt', '<html>' + quote)
  put(workspace, 'docs/resposta.txt', JSON.stringify({ quote }))
  put(workspace, 'docs/mapa.txt', 'Isto é o que a tela FAZ hoje.\n' + quote)
  put(workspace, 'produto/package.json', '{}')
  put(workspace, 'produto/README.md', quote)
  for (const file of ['regra.ts', 'pagina.txt', 'resposta.txt', 'mapa.txt', 'nada.md'])
    assert.ok(use('../docs/' + file), file)
  assert.ok(use('../produto/README.md'))
  assert.ok(!use('../docs/regra.md'))
})

const specCases: [string, string][] = [
  ['teste-ignorado', passing.replace('test(', 'test.skip(')],
  ['teste-ignorado', passing.replace('test(', 'test.fail(')],
  ['id-repetido', passing + '\n' + passing.replace('mostrar', 'exibir')],
  [
    'valor-preso-ao-rotulo',
    passing.replace(
      'await expect(',
      `const total = page.getByText('Total:')
    await expect.soft(total.first()).toContainText('5')
    await expect(`,
    ),
  ],
  [
    'valor-da-tela',
    passing.replace(
      'await expect(',
      `const lido = await page.getByRole('status').textContent()
    await expect(page.getByRole('status')).toHaveText(lido ?? '')
    await expect(`,
    ),
  ],
  [
    'valor-preso-ao-rotulo',
    passing.replace(
      'await expect(',
      `await expect(page.getByText('Total:')).toContainText('5')
    await expect(`,
    ),
  ],
  [
    'valor-da-tela',
    passing.replace('await expect(', 'await expect(page).toHaveScreenshot()\n    await expect('),
  ],
]

for (const [code, spec] of specCases) {
  test(`the code check reports ${code} and accepts the neighbor`, (context) => {
    const { suite } = valid(context)
    put(suite, 'tests/itens/salvar.spec.ts', specText(spec))
    assert.ok(codes(suite).includes(code), codes(suite).join())
    put(suite, 'tests/itens/salvar.spec.ts', specText(passing))
    assert.ok(!codes(suite).includes(code))
  })
}

const accepted: [string, string][] = [
  ['valor-preso-ao-rotulo', `await expect(page.getByText('Resultados:')).toBeVisible()`],
  [
    'valor-preso-ao-rotulo',
    `await expect(page.getByRole('listitem').filter({ has: page.getByText('Total:') })).toHaveText(nome)`,
  ],
  [
    'invariante-insuficiente',
    `await expect(page.getByRole('table')).not.toContainText('Nenhum registro')`,
  ],
]

for (const [code, line] of accepted) {
  test(`${code} does not refuse a sound assertion: ${line}`, (context) => {
    const { suite } = valid(context)
    put(suite, 'tools/plano.json', planText({ rules: [], cases: [{ ...CASE, regra: 'INV-ERRO' }] }))
    const spec = passing.replace('await expect(', `${line}\n    await expect(`)
    put(suite, 'tests/itens/salvar.spec.ts', specText(spec))
    assert.ok(!codes(suite).includes(code), codes(suite).join())
  })
}

test('an invariant does not justify a literal message', (context) => {
  const { suite } = valid(context)
  put(suite, 'tools/plano.json', planText({ rules: [], cases: [{ ...CASE, regra: 'INV-GRAVA' }] }))
  const invented = passing.replace(
    'toBeVisible()',
    "toBeVisible()\n    await expect(page.getByRole('status')).toHaveText('Gravado com sucesso')",
  )
  put(suite, 'tests/itens/salvar.spec.ts', specText(invented))
  assert.ok(codes(suite).includes('invariante-insuficiente'))
  put(suite, 'tests/itens/salvar.spec.ts', specText(passing))
  assert.ok(!codes(suite).includes('invariante-insuficiente'))
})

test('a changed mechanism, a stale proof and standards blockers are reported', (context) => {
  const { suite } = valid(context)
  put(suite, 'tools/resultados/prova.json', JSON.stringify({ hash: suiteHash(suite) }))
  assert.deepEqual(codes(suite), ['sem-caso-de-falha'])
  const mechanism = join(suite, 'tools/prova/sabotagem.ts')
  put(suite, 'tools/prova/sabotagem.ts', readFileSync(mechanism, 'utf8') + '// changed\n')
  assert.deepEqual(codes(suite).sort(), ['mecanismo-alterado', 'prova-velha', 'sem-caso-de-falha'])
  rmSync(join(suite, 'tests/itens/salvar.spec.ts'))
  put(suite, 'tests/Itens.spec.ts', specText(passing))
  assert.ok(codes(suite).includes('padrao:spec-name'))
})

test('create never overwrites and adds the database helper only on request', (context) => {
  const { workspace, suite } = webSuite(context)
  assert.throws(() => createSuite(suite, 'demo'), /not empty/)
  assert.throws(() => createSuite(join(workspace, 'x'), 'Nome Ruim'), /kebab-case/)
  assert.throws(() => readFileSync(join(suite, 'tools/banco.ts')), /ENOENT/)
  const other = join(workspace, 'com-banco')
  createSuite(other, 'demo', { database: true })
  assert.match(readFileSync(join(other, 'tools/banco.ts'), 'utf8'), /BEGIN READ ONLY/)
  assert.match(readFileSync(join(other, 'package.json'), 'utf8'), /"pg": "8\.23\.1"/)
  const local = join(workspace, 'com-endereco')
  createSuite(local, 'demo', { address: 'http://127.0.0.1:4100' })
  const settings = readFileSync(join(local, 'tools/ambiente.ts'), 'utf8')
  assert.match(settings, /ENDERECO_PADRAO = 'http:\/\/127\.0\.0\.1:4100'/)
  const production = { address: 'https://loja.example.com' }
  assert.throws(
    () => createSuite(join(workspace, 'y'), 'demo', production),
    /must be a local address/,
  )
  // The repository ignores .env files: the example must still reach whoever installs the kit.
  const example = 'src/modules/automation/web/suite/.env.exemplo.modelo'
  assert.ok(existsSync(join(local, '.env.exemplo')))
  assert.equal(spawnSync('git', ['check-ignore', '--no-index', '-q', example]).status, 1)
})

const TABLE = `  const VALORES = [
    { codigo: '@IT-01', nome: 'curto' },
    { codigo: '@IT-02', nome: 'comprido' },
  ]
  for (const { codigo, nome } of VALORES) {
    test(\`deve mostrar o item de nome \${nome}\`, { tag: codigo }, async ({ page }) => {
      // Preparação
      await page.goto('/')
      // Ação
      await page.getByRole('textbox', { name: 'Nome' }).fill(nome)
      // Validação
      await expect(page.getByRole('cell', { name: nome })).toBeVisible()
    })
  }`

test('a table of values links each row to its own case', (context) => {
  const { suite } = valid(context)
  put(suite, 'tools/plano.json', planText({ cases: [CASE, second] }))
  put(suite, 'tests/itens/salvar.spec.ts', specText(TABLE))
  assert.deepEqual(codes(suite), ['sem-caso-de-falha'])
})

test('a table cannot carry invariant cases or hide its rows', (context) => {
  const { suite } = valid(context)
  put(suite, 'tools/plano.json', planText({ cases: [CASE, { ...second, regra: 'INV-GRAVA' }] }))
  put(suite, 'tests/itens/salvar.spec.ts', specText(TABLE))
  assert.ok(codes(suite).includes('invariante-em-tabela'))
  const filtered = TABLE.replace('of VALORES)', 'of VALORES.slice(1))')
  put(suite, 'tests/itens/salvar.spec.ts', specText(filtered))
  assert.ok(codes(suite).includes('tabela-ilegivel'))
})

const refusal = (
  id: string,
  value: string,
  extra = '',
) => `  test('deve recusar o nome ${value}', { tag: '@${id}' }, async ({ tela }) => {
    await tela.salvar('${value}')
    await expect(tela.aviso).toBeVisible()${extra}
  })`

test('a long pair of equal tests is refused, a medium one is noted and a short one is accepted', () => {
  const file = 'tests/itens/perfis.spec.ts'
  const found = (steps: number) => {
    const body = "    await tela.salvar('x')\n".repeat(steps)
    const tests = ['IT-01', 'IT-02'].map(
      (id) =>
        `  test('deve salvar com o perfil ${id}', { tag: '@${id}' }, async ({ tela }) => {\n${body}  })`,
    )
    return checkStructure([{ file, text: specText(tests.join('\n')) }], new Set()).map(
      ({ codigo, nivel }) => [codigo, nivel],
    )
  }
  assert.deepEqual(found(12), [['testes-iguais', 'bloqueio']])
  assert.deepEqual(found(6), [['testes-iguais', 'alerta']])
  assert.deepEqual(found(5), [])
})

test('a quotation cut in the middle is noted with the whole sentence', (context) => {
  const { suite } = webSuite(context)
  const document = `# Regras

O cliente e os produtos informados devem existir
e estar ativos. O limite é 1.000. O total usa duas casas.

- Motivo com no mínimo 10 letras, sem espaços

| Papel | Pode excluir o item |
`
  put(suite, 'docs/fontes/regra.md', document)
  const cut = (trecho: string) => {
    const sources = [{ id: 'F1', tipo: 'documento', arquivo: 'docs/fontes/regra.md' }]
    put(suite, 'tools/plano.json', planText({ sources, rules: [{ ...RULE, trecho }] }))
    return checkSources(suite, readPlan(suite)).map(({ codigo, nivel, mensagem }) => {
      assert.match(mensagem, /O cliente e os produtos informados/)
      return [codigo, nivel]
    })
  }
  assert.deepEqual(cut('existir e estar ativos.'), [['trecho-cortado', 'alerta']])
  assert.deepEqual(cut('O cliente e os produtos informados devem existir e estar ativos'), [])
  assert.deepEqual(cut('O limite é 1.000.'), [])
  assert.deepEqual(cut('O total usa duas casas.'), [])
  assert.deepEqual(cut('no mínimo 10 letras'), [])
  assert.deepEqual(cut('Pode excluir o item'), [])
})

test('three tests that differ only in data must become a table', () => {
  const file = 'tests/itens/recusas.spec.ts'
  const three = ['IT-01', 'IT-02', 'IT-03'].map((id, index) => refusal(id, 'x'.repeat(index)))
  const found = (tests: string[], invariant = new Set<string>()) =>
    checkStructure([{ file, text: specText(tests.join('\n')) }], invariant).map(
      ({ codigo }) => codigo,
    )
  assert.deepEqual(found(three), ['testes-iguais'])
  assert.deepEqual(found(three.slice(1)), [])
  assert.deepEqual(found(three, new Set(['IT-02'])), [])
  const different = refusal('IT-04', 'y', '\n    await expect(tela.lista).toBeVisible()')
  assert.deepEqual(found([...three.slice(1), different]), [])
})

test('a page locator written in two tests belongs to the page object', () => {
  const uses = (id: string, name: string) => ({
    file: `tests/itens/${id}.spec.ts`,
    text: specText(`  test('deve abrir', { tag: '@${id}' }, async ({ page }) => {
    await expect(page.getByRole('cell', { name: '${name}' })).toBeVisible()
  })`),
  })
  const found = (second: string) =>
    checkStructure([uses('IT-01', 'a'), uses('IT-02', second)], new Set()).map(
      ({ codigo }) => codigo,
    )
  assert.deepEqual(found('a'), ['localizador-repetido'])
  assert.deepEqual(found('b'), [])
})

test('a step cannot depend on what the screen happens to show', () => {
  const found = (body: string, file = 'telas/item.ts') =>
    checkConditions(file, `async function escolher(campo) {\n${body}\n}`).length
  assert.equal(found('if (await campo.count()) await campo.click()'), 1)
  assert.equal(found('const ha = await campo.isVisible()\nif (!ha) return'), 1)
  assert.equal(found(';(await campo.isEnabled()) && (await campo.click())'), 1)
  assert.equal(found('return (await campo.isChecked()) ? 1 : 2'), 1)
  assert.equal(found('for (;;) {\nif (!(await proxima.isEnabled())) return\n}'), 0)
  assert.equal(found('for (;;) {\nif (await campo.count()) await campo.click()\n}'), 1)
  assert.equal(found('if (quantidade) await campo.fill(quantidade)'), 0)
  assert.equal(found('return campo.count()'), 0)
  assert.equal(found('if (await campo.count()) return', 'suporte/acesso.ts'), 0)
  assert.equal(found('if (await campo.isVisible().catch(() => false)) await campo.click()'), 1)
  const step =
    "const item = await test.step('cria', async () => ler(await campo.count()))\nif (item.obs) return"
  assert.equal(found(step), 0)
  const other = '\n}\nasync function somar(total) {\nif (total) await campo.click()'
  assert.equal(found('const total = await campo.count()\nreturn total' + other), 0)
})

test('a locator cannot stop at the label of a value', () => {
  const found = (locator: string, file = 'telas/item.ts') =>
    checkLocators(file, `const total = page.${locator}`).length
  assert.equal(found('getByText(/^Total geral:/)'), 1)
  assert.equal(found("getByText('Total geral: ')"), 1)
  assert.equal(found('getByText(/Total:\\s*$/i)'), 0)
  assert.equal(found('getByText(/Total:\\s*/i)'), 1)
  assert.equal(found('getByText(`Total: ${valor}`)'), 0)
  assert.equal(found('getByText(/^Total: R\\$ \\d+/)'), 0)
  assert.equal(found("getByRole('group', { name: 'Total:' })"), 0)
  assert.equal(found("getByText('Total:')", 'suporte/acesso.ts'), 0)
})

test('a rule that names an action needs a case, a question or a reason', () => {
  const rule = { ...RULE, trecho: 'Depois de criar ou editar, a pessoa vê o item' }
  const codesOf = (parts: PlanParts, title: string) => {
    const plan = JSON.parse(planText({ rules: [rule], ...parts })) as Plan
    return checkActions(plan, [{ text: `test('${title}', { tag: '@IT-01' }, f) // editar` }]).map(
      ({ onde }) => onde,
    )
  }
  assert.deepEqual(codesOf({}, 'Criar mostra o item'), ['IT-R1: editar'])
  assert.deepEqual(codesOf({}, 'Alterar o nome mostra o item'), [])
  const asks = (trecho: string) =>
    codesOf({ rules: [{ ...RULE, trecho }] }, 'Criar mostra o item').join()
  assert.equal(asks('Só o gerente pode excluir ou alterar'), 'IT-R1: editar,IT-R1: excluir')
  assert.equal(asks('O pedido pago não pode ser cancelado'), 'IT-R1: cancelar')
  assert.equal(asks('O desconto exclusivo aparece ao alternar entre as abas da editora'), '')
  assert.equal(asks('Quando o pedido é cancelado, o estoque volta'), 'IT-R1: cancelar')
  assert.equal(asks('Pedidos cancelados não entram no total'), '')
  assert.deepEqual(codesOf({ rules: [RULE] }, 'Criar mostra o item'), [])
  const skipped = [{ regra: 'IT-R1', motivo: 'A edição fica na suíte de API' }]
  assert.deepEqual(codesOf({ skipped }, 'Criar mostra o item'), [])
})

test('a scratch script left in the suite root stops the delivery', (context) => {
  const { suite } = valid(context)
  put(suite, 'sobra.tmp.cjs', '')
  assert.ok(codes(suite).includes('arquivo-solto'))
  rmSync(join(suite, 'sobra.tmp.cjs'))
  assert.ok(!codes(suite).includes('arquivo-solto'))
})

test('the written guarantees match the catalogue', (context) => {
  const text = readFileSync(join(webSuite(context).suite, 'docs/garantias.md'), 'utf8')
  const rows = [...text.matchAll(/^\| `(INV-\w+)` \| (.+?) \| (.+?) \|$/gm)]
  assert.deepEqual(
    Object.fromEntries(rows.map(([, id, rule, limit]) => [id, { text: rule, limit }])),
    INVARIANTS,
  )
})

test('the way a test is written is checked, with the way out', () => {
  const file = 'tests/itens/salvar.spec.ts'
  const found = (text: string, where = file) =>
    checkWriting(where, text).map(({ codigo }) => codigo)
  assert.deepEqual(found(specText(passing)), [])
  assert.deepEqual(found(specText(TABLE)), [])
  assert.deepEqual(found(specText(passing.replace('deve mostrar', 'mostra'))), ['titulo-do-teste'])
  assert.deepEqual(found(specText(passing.replace('// Ação\n', '\n'))), ['tres-partes'])
  const swapped = passing.replace('// Ação', '// X').replace('// Validação', '// Ação')
  assert.deepEqual(found(specText(swapped.replace('// X', '// Validação'))), ['tres-partes'])
  const list = "const casos = [{ termo: (m: string) => m.toUpperCase() }, { termo: 'fixo' }]"
  assert.deepEqual(found(list), ['funcao-na-lista', 'nome-curto'])
  assert.deepEqual(found("const casos = [{ termo: 'fixo' }]"), [])
  assert.deepEqual(found('const x = 1', 'dados/item.ts'), ['nome-curto'])
  assert.deepEqual(found('const id = 1', 'dados/item.ts'), [])
})

test('an open question must be written for the people who answer it', (context) => {
  const { suite } = valid(context)
  const asked = (id: string) => ({
    id,
    duvida: 'E o inativo?',
    impacto: 'nenhum',
    casosQueMudam: [],
  })
  put(suite, 'tools/plano.json', planText({ questions: [asked('P2')] }))
  assert.ok(codes(suite).includes('pergunta-sem-registro'))
  put(suite, 'tools/plano.json', planText({ questions: [asked('P1')] }))
  assert.ok(!codes(suite).includes('pergunta-sem-registro'))
})

test('a note for people does not ask for a new proof', (context) => {
  const { suite } = valid(context)
  const before = suiteHash(suite)
  put(suite, 'docs/sistema.md', '# Outro texto\n')
  assert.equal(suiteHash(suite), before)
  put(suite, 'dados/item.ts', 'export const item = 1\n')
  assert.notEqual(suiteHash(suite), before)
})

test('a permission is checked on the screen, not only through the API', (context) => {
  const { suite } = valid(context)
  const found = (needs: string, tipo = 'permissao', action = '') => {
    const second = { ...CASE, id: 'IT-02', tipo }
    put(suite, 'tools/plano.json', planText({ cases: [CASE, second] }))
    const body = `const nome = 'fixo'
    // Preparação
    // Ação
    ${action}
    // Validação
    expect(nome).toBe('fixo')`
    const other = `  test('não deve deixar a leitura criar', { tag: '@IT-02' }, async (${needs}) => {\n${body}\n  })`
    put(suite, 'tests/itens/salvar.spec.ts', specText(`${passing}\n${other}`))
    return codes(suite).filter((code) => code.endsWith('-sem-tela'))
  }
  const fixtures = (text: string) =>
    put(
      suite,
      'suporte/teste.ts',
      `import { test as base } from '@playwright/test'\nexport const test = base.extend({\n${text}\n})\nexport { expect } from '@playwright/test'\n`,
    )
  assert.deepEqual(found('{ request, limpeza }'), ['permissao-sem-tela'])
  assert.deepEqual(found('{ request }', 'negativo'), ['teste-sem-tela'])
  assert.deepEqual(found('{ page }', 'permissao', "await page.goto('/')"), [])
  const api = "await page.request.delete('/api/itens/1')"
  assert.deepEqual(found('{ page }', 'permissao', api), ['permissao-sem-tela'])
  fixtures(`itens: async ({ request }, usar) => usar(request),
  gravados: [async ({ itens }, usar) => usar(itens), { timeout: 1 }],
  lista: ({ page }, usar) => usar(page),
  cadastro: ({ lista }, usar) => usar(lista),
  deFora: importado,`)
  assert.deepEqual(found('{ gravados }'), ['permissao-sem-tela'])
  assert.deepEqual(found('{ gravados, cadastro: tela }'), [])
  // What cannot be read here is left to the reviewer.
  assert.deepEqual(found('{ deFora }'), [])
})

test('what the suite says about itself is not a source, and a rule without a test says so', (context) => {
  const { suite } = valid(context)
  const from = (arquivo: string) => {
    put(suite, arquivo, `Ao salvar, ${RULE.trecho}.\n`)
    const sources = [{ id: 'F1', tipo: 'documento', arquivo }]
    put(suite, 'tools/plano.json', planText({ sources }))
    return codes(suite).includes('fonte-e-codigo')
  }
  assert.equal(from('docs/sistema.md'), true)
  assert.equal(from('docs/regras.md'), true)
  assert.equal(from('docs/fontes/pedido.md'), false)
  const open = { id: 'P1', duvida: 'E o limite?', impacto: 'a', casosQueMudam: [], regra: 'IT-R2' }
  const rules = [RULE, { ...RULE, id: 'IT-R2', texto: 'Outra' }]
  const plan = JSON.parse(planText({ rules, questions: [open] })) as Plan
  writeRules(suite, plan, new Map())
  const text = readFileSync(join(suite, 'docs/regras.md'), 'utf8')
  assert.match(text, /Regra `IT-R2`[^]*Sem teste: há pergunta em aberto \(P1\)/)
})

test('an invented message is refused as a pattern or a constant too', (context) => {
  const { suite } = valid(context)
  const cases = [{ ...CASE, regra: 'INV-GRAVA' }]
  put(suite, 'tools/plano.json', planText({ rules: [], cases }))
  const refused = (setup: string, expected: string) => {
    const last = `await expect(page.getByRole('status')).toHaveText(${expected})\n  })`
    const body = passing.replace(/await expect[^]*$/, last)
    put(suite, 'tests/itens/salvar.spec.ts', specText(body.replace('// Ação', setup + '// Ação')))
    return codes(suite).includes('invariante-insuficiente')
  }
  assert.equal(refused('', '/Gravado com sucesso/'), true)
  assert.equal(refused("const aviso = 'Gravado com sucesso'\n", 'aviso'), true)
  assert.equal(refused('', '/\\S/'), false)
  const typed = "const cor = 'azul'\nawait page.getByLabel('Cor').fill(cor)\n"
  assert.equal(refused(typed, 'cor'), false)
  assert.equal(refused(typed, '/cor azul/'), false)
  assert.equal(refused('', '/status: Gravado/'), true)
  assert.equal(refused('', '/\\d+/gim'), false)
})
