import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  deriveDraft,
  type Draft,
  marksOf,
  type Material,
  unplacedArea,
} from '../../src/modules/axiom/coverage/derive.js'
import { mergeDraft } from '../../src/modules/axiom/coverage/merge.js'
import {
  type Area,
  type Case,
  emptyMap,
  fold,
  sourceGroups,
} from '../../src/modules/axiom/coverage/model.js'
import {
  documentStatements,
  placeOf,
  plain,
  type Statement,
} from '../../src/modules/axiom/coverage/rule-cases.js'
import type { FileKind, SourceFile } from '../../src/modules/axiom/coverage/sources.js'
import type { Rule as KnownRule } from '../../src/modules/axiom/knowledge-rules.js'

const file = (path: string, kind: FileKind, content: string): SourceFile => ({
  ...{ key: `loja:${path}`, path, kind, content, digest: content, changed: 0 },
})
const doc = (content: string, path = 'docs/regras.md') => file(path, 'document', content)
const routes = (...list: [path: string, label?: string][]) => {
  const lines = list.map(
    ([path, label]) => `  { path: '${path}'${label ? `, label: '${label}'` : ''} },`,
  )
  return file('src/routes.ts', 'script', `export const routes = [\n${lines.join('\n')}\n]\n`)
}
const screens = routes(
  ['/clientes', 'Clientes'],
  ['/fornecedores', 'Fornecedores'],
  ['/carrinho', 'Carrinho'],
)
const material = (files: SourceFile[], over: Partial<Material> = {}): Material => ({
  ...{ files, gaps: [], unread: [], knowledge: [], tickets: [] },
  ...over,
})
const read = (files: SourceFile[], over: Partial<Material> = {}) =>
  deriveDraft(material(files, over), sourceGroups)
/** One document below the heading of a known screen. */
const cart = (body: string) => read([screens, doc(`## Carrinho\n\n${body}\n`)])
const ruled = ({ cases }: Draft) => cases.filter((item) => item.rule)
const expected = (draft: Draft) =>
  ruled(draft).flatMap((item) => (item.state === 'defined' ? [item.expected] : []))
const kinds = (draft: Draft) =>
  ruled(draft).flatMap((item) => (item.state === 'question' ? [item.kind] : []))
const placed = (draft: Draft) =>
  ruled(draft).map((item) => {
    const area = draft.areas.find((entry) => entry.id === item.area)
    return `${item.state} ${area?.detail ?? ''}`
  })

test('a rule keeps the limit written on the next line and its first line number', () => {
  const draft = cart('O cupom não pode passar de\n10% do total, exceto\npara o plano ouro.')
  assert.deepEqual(expected(draft), [
    'O cupom não pode passar de 10% do total, exceto para o plano ouro.',
  ])
  assert.equal(draft.rules[0]?.line, 3)
  const two = cart('A tela abre cedo.\nO total deve somar. O **frete** deve\nser pago.')
  assert.deepEqual(
    two.rules.map(({ line }) => line),
    [4, 4],
  )
  // A number at the start of a line is not a list that begins at ten.
  assert.deepEqual(expected(cart('A compra não pode passar de\n10. Depois disso, avise.')), [
    'A compra não pode passar de 10.',
  ])
  assert.deepEqual(expected(cart('> O cupom não pode passar de\n> 10% do total.')), [
    'O cupom não pode passar de 10% do total.',
  ])
})

test('an abbreviation does not end a sentence and a complete sentence does', () => {
  assert.deepEqual(expected(cart('O pedido deve ter no máx. 10 itens. O frete deve ser pago.')), [
    'O pedido deve ter no máx. 10 itens.',
    'O frete deve ser pago.',
  ])
  assert.deepEqual(expected(cart('O campo deve aceitar o Sr. Silva como nome.')), [
    'O campo deve aceitar o Sr. Silva como nome.',
  ])
})

test('a sentence without its complement is a question', () => {
  assert.deepEqual(kinds(cart('O cupom não pode passar de')), ['incomplete'])
  assert.deepEqual(kinds(cart('O pedido deve informar:')), ['incomplete'])
  assert.deepEqual(kinds(cart('- Somente leitura\n- Obrigatório')), ['fragment'])
  assert.deepEqual(expected(cart('Máx. 5 itens.')), ['Máx. 5 itens.'])
})

test('an exception stays with the only rule that it can change', () => {
  const rule = 'O endereço é obrigatório para fechar.'
  const exception = 'Exceção: a retirada na loja dispensa o endereço.'
  assert.deepEqual(expected(cart(`${rule} ${exception}`)), [`${rule} ${exception}`])
  assert.deepEqual(expected(cart(`${rule}\n\n${exception}`)), [`${rule} ${exception}`])
  assert.deepEqual(expected(cart(`- ${rule}\n- ${exception}`)), [`${rule} - ${exception}`])
  assert.deepEqual(expected(cart(`- O frete deve ser pago.\n- ${rule}\n  - ${exception}`)), [
    'O frete deve ser pago.',
    `${rule} - ${exception}`,
  ])
  assert.deepEqual(expected(cart(`${rule} Ele deve ter um CEP.`)), [`${rule} Ele deve ter um CEP.`])
})

test('an exception that could change more than one rule is a question', () => {
  const list = cart('- O frete deve ser pago.\n- O nome é obrigatório.\n- Exceção: plano ouro.')
  assert.deepEqual(expected(list), ['O frete deve ser pago.', 'O nome é obrigatório.'])
  assert.deepEqual(kinds(list), ['exception'])
  const apart = cart('O frete deve ser pago.\n\n### Exceções\n\n- O plano ouro não paga frete.')
  assert.deepEqual(kinds(apart), ['exception'])
  assert.deepEqual(placed(apart), ['defined /carrinho', 'question /carrinho'])
  assert.deepEqual(kinds(cart('Exceção: o plano ouro não paga frete.')), ['exception'])
})

test('items complete the sentence above them, so a prohibition never turns into a rule', () => {
  assert.deepEqual(expected(cart('O cupom não pode:\n\n- ser usado só uma vez\n- passar de 10%')), [
    'O cupom não pode: ser usado só uma vez',
    'O cupom não pode: passar de 10%',
  ])
  assert.deepEqual(
    expected(cart('- O cupom não pode:\n  - passar de 10%\n- O frete deve ser pago.')),
    ['O cupom não pode: passar de 10%', 'O frete deve ser pago.'],
  )
  assert.deepEqual(expected(cart('Regras do cupom:\n- O cupom deve ter validade.')), [
    'O cupom deve ter validade.',
  ])
  assert.deepEqual(expected(cart('O frete deve ser pago. O cupom não pode:\n- passar de 10%')), [
    'O frete deve ser pago.',
    'O cupom não pode: passar de 10%',
  ])
})

test('tentative, revoked and asked texts are questions and never an expected result', () => {
  const rule = 'o frete deve ser grátis acima de R$ 200'
  for (const text of [
    `TODO: confirmar se ${rule}.`,
    `**Hipótese:** ${rule}.`,
    `[Proposta] - ${rule}.`,
    `Revogado: ${rule}.`,
    `Neste caso ${rule} (a confirmar).`,
    `Talvez ${rule}.`,
  ])
    assert.deepEqual([kinds(cart(text)), expected(cart(text))], [['tentative'], []], text)
  assert.deepEqual(kinds(cart(`Será que ${rule}?`)), ['question'])
  // Common words that only look like a sign.
  for (const text of ['Todo pedido deve ter um cliente.', 'O pedido pendente deve aparecer.'])
    assert.deepEqual(expected(cart(text)), [text])
})

test('struck text, comments and code are not read', () => {
  const rule = 'O frete deve ser grátis.'
  for (const text of [`~~${rule}~~`, `<!--\n${rule}\n-->`, `\`\`\`txt\n${rule}\n\`\`\``])
    assert.deepEqual(ruled(cart(text)), [], text)
  assert.deepEqual(expected(cart('O limite deve ser ~~10~~ 15 itens.')), [
    'O limite deve ser 15 itens.',
  ])
  const after = cart(`<!-- nota\nlonga -->\n${rule}`)
  assert.deepEqual([expected(after), after.rules[0]?.line], [[rule], 5])
  const open = cart(`<!-- sem fim\n\n${rule}`)
  assert.deepEqual(ruled(open), [])
  assert.match(open.gaps.join(' '), /comentário sem fim/)
  assert.deepEqual(cart(`Use \`<!--\` com cuidado. ${rule}`).gaps, [])
})

test('a document or a section that is not in force only gives questions', () => {
  const body = '## Carrinho\n\nO frete deve ser grátis.\n'
  for (const top of [
    '---\ntitle: x\nstatus: rascunho\n---\n',
    '---\ndraft: true\n---\n',
    'Status: proposta\n\n',
    '## Status\n\nObsoleto\n\n',
  ]) {
    const draft = read([screens, doc(top + body)])
    assert.deepEqual([expected(draft), kinds(draft)], [[], ['tentative']], top)
    assert.match(draft.gaps.join(' '), /docs\/regras\.md está marcado como/)
  }
  const valid = read([screens, doc(`---\nstatus: aprovado\n---\n${body}`)])
  assert.deepEqual([valid.gaps, valid.rules[0]?.line], [[], 6])
  assert.deepEqual(kinds(cart('### Regras revogadas\n\nO frete deve ser grátis.')), ['tentative'])
})

test('the text keeps operators and identifiers and loses only the marks', () => {
  assert.equal(
    plain('O **total** deve ser _10*2_ se `qtd_itens` for *2*.'),
    'O total deve ser 10*2 se qtd_itens for 2.',
  )
  for (const product of ['2 *3', '2* 3', '2 * 3', '2**3']) assert.equal(plain(product), product)
  assert.equal(plain('Veja [a regra](x.md) de qtd\\_itens'), 'Veja a regra de qtd_itens')
  assert.deepEqual(expected(cart('O total deve ser 10*2 quando qtd_itens for 2.')), [
    'O total deve ser 10*2 quando qtd_itens for 2.',
  ])
})

test('limits written in other common ways are rules, and a date is not', () => {
  for (const text of [
    'O carrinho aceita até 5 unidades.',
    'Máximo de 5 unidades por produto.',
    'O estoque nunca fica negativo.',
    'O total sempre soma o frete.',
  ])
    assert.deepEqual(expected(cart(text)), [text])
  assert.deepEqual(ruled(cart('Até 2024 a loja atendia por telefone.')), [])
})

test('a table gives the rows that are sentences and one question about the others', () => {
  const head = '| Campo | Obrigatório | Limite |\n| --- | --- | --- |\n'
  const table = cart(`${head}| Nome | Sim | 100 |\n| CPF | Sim | 11 |`)
  assert.deepEqual([expected(table), kinds(table)], [[], ['table']])
  const mixed = cart(
    '| Item | Regra |\n|---|---|\n| Cupom | não pode passar de 10% |\n| Frete | 15 |',
  )
  assert.deepEqual(expected(mixed), ['Cupom | não pode passar de 10%'])
  assert.deepEqual(kinds(mixed), ['table'])
  // A table without the outer bars, right below a sentence.
  const bare = cart('O frete deve ser pago.\nCampo | Limite\n--- | ---\nNome | 100')
  assert.deepEqual([expected(bare), kinds(bare)], [['O frete deve ser pago.'], ['table']])
  assert.deepEqual(ruled(cart('| Cor | Uso |\n|---|---|\n| Azul | Botão |')), [])
})

test('a long text and a hidden value are questions, and the cut is announced', () => {
  const long = cart(`O pedido deve ${'conferir o estoque e '.repeat(40)}gravar.`)
  assert.deepEqual(kinds(long), ['long'])
  assert.ok((long.rules[0]?.text.length ?? 0) <= 600)
  assert.deepEqual(kinds(cart('O token: abc123 deve expirar em 5 minutos.')), ['redacted'])
  const many = Array.from({ length: 2005 }, (_, index) => `- O item ${index} deve ter preço.`)
  const cutOff = cart(many.join('\n'))
  assert.equal(cutOff.rules.length, 2000)
  assert.match(cutOff.gaps.join(' '), /docs\/regras\.md: 5 regra\(s\) fora do mapa/)
})

test('the same sentence below two screens is one rule with a case in each screen', () => {
  const text = 'O nome é obrigatório para salvar.'
  const draft = read([screens, doc(`## Clientes\n\n${text}\n\n## Fornecedores\n\n${text}\n`)])
  assert.equal(draft.rules.length, 1)
  assert.deepEqual(placed(draft), ['defined /clientes', 'defined /fornecedores'])
  const ids = draft.cases.map((item) => item.id)
  assert.equal(new Set(ids).size, ids.length)
})

test('two documents with other numbers in the same rule are a dispute', () => {
  const rule = (value: number) => `## Carrinho\n\nO cupom dá no máximo ${value}% de desconto.\n`
  const draft = read([screens, doc(rule(10), 'docs/a.md'), doc(rule(15), 'docs/b.md')])
  assert.deepEqual([expected(draft), kinds(draft)], [[], ['conflict', 'conflict']])
  assert.match(ruled(draft)[0]?.missing ?? '', /b\.md, linha 3: “O cupom dá no máximo 15%/)
  const same = read([screens, doc(rule(10), 'docs/a.md'), doc(rule(10), 'docs/b.md')])
  assert.equal(expected(same).length, 2)
  assert.equal(expected(cart('- A etapa 1 deve abrir.\n- A etapa 2 deve abrir.')).length, 2)
})

const feature = (body: string, tag = '') =>
  read([screens, doc(`${tag}Funcionalidade: Carrinho\n\n${body}`, 'docs/compra.feature')])

test('each example of a scenario outline gives its own values', () => {
  const outline = `Esquema do Cenário: Cupom de <total>
    Dado um total de <total>
    Quando aplico o cupom
    Então pago <final>
    Exemplos:
      | total | final |
      | 100   | 90    |
      | 200   | 180   |`
  const draft = feature(outline)
  assert.deepEqual(expected(draft), ['pago 90', 'pago 180'])
  assert.match(ruled(draft)[1]?.steps.join('|') ?? '', /Dado um total de 200/)
  assert.deepEqual(kinds(feature(outline.replace('| final |', '| outro |'))), [
    'incomplete',
    'incomplete',
  ])
  assert.deepEqual(kinds(feature('Esquema do Cenário: A\nQuando abro\nEntão vejo <x>')), [
    'incomplete',
  ])
})

test('a mark above a table of examples makes only the rows of that table provisional', () => {
  const steps = 'Esquema do Cenário: Cupom\nDado um total de <total>\nEntão pago <final>\n'
  const table = (total: number, final: number, tag = '', name = 'Exemplos') =>
    `${tag}\n${name}:\n| total | final |\n| ${total} | ${final} |\n`
  const published = table(100, 90)
  for (const tag of ['@wip', '@draft', '@revogada', '@smoke @wip', '@wip\n\n# nota\n@smoke']) {
    const alone = feature(steps + table(100, 90, tag))
    assert.deepEqual([expected(alone), kinds(alone)], [[], ['tentative']], tag)
    assert.match(ruled(alone)[0]?.missing ?? '', /exemplos estão marcados como provisórios/)
    const last = feature(steps + published + table(200, 180, tag))
    assert.deepEqual([expected(last), kinds(last)], [['pago 90'], ['tentative']], tag)
    // The mark does not reach the next table.
    const first = feature(steps + table(200, 180, tag, 'Examples') + published)
    assert.deepEqual([expected(first), kinds(first)], [['pago 90'], ['tentative']], tag)
  }
  const next = 'Cenário: Sair\nQuando saio\nEntão volto para a loja\n'
  const after = feature(steps + table(100, 90, '@wip') + next)
  assert.deepEqual([expected(after), kinds(after)], [['volto para a loja'], ['tentative']])
  // Another mark says nothing about the state, and the mark of the scenario reaches every table.
  assert.deepEqual(expected(feature(steps + table(100, 90, '@smoke'))), ['pago 90'])
  const whole = feature(`@wip\n${steps}${published}${table(200, 180, '@smoke')}`)
  assert.deepEqual([expected(whole), kinds(whole)], [[], ['tentative', 'tentative']])
})

test('a scenario with only provisional tables without rows is not a confirmed rule', () => {
  const steps = 'Esquema do Cenário: Cupom\nQuando aplico\nEntão pago menos\n'
  const empty = 'Exemplos:\n| total |\n'
  assert.deepEqual(kinds(feature(`${steps}@wip\n${empty}`)), ['tentative'])
  assert.deepEqual(expected(feature(`${steps}@wip\n${empty}${empty}`)), ['pago menos'])
})

test('a scenario keeps its background, tables, texts and results in the middle', () => {
  const draft = feature(`Contexto:
    Dado um cliente ouro
  Regra: Fechamento
    Contexto:
      E um item no carrinho
    # comentário
    Cenário: Fechar a compra
      Quando abro o resumo
      Então vejo os valores:
        | frete | 15 |
      Quando confirmo
      Então vejo a mensagem
        """
        Então obrigado
        """
      Mas não vejo o cupom
  Regra: Outra
    Cenário: Sair do carrinho
      Quando saio
      Então volto para a loja`)
  const [close, leave] = ruled(draft)
  assert.equal(
    close?.expected,
    'vejo os valores: | frete | 15 | vejo a mensagem Então obrigado não vejo o cupom',
  )
  assert.deepEqual(close.steps.slice(1), [
    'Dado um cliente ouro',
    'E um item no carrinho',
    'Quando abro o resumo',
    'Então vejo os valores: | frete | 15 |',
    'Quando confirmo',
  ])
  assert.deepEqual(leave?.steps.slice(1), ['Dado um cliente ouro', 'Quando saio'])
})

test('scenarios with another condition are other rules, and no scenario is lost', () => {
  const one = (given: string) =>
    `Cenário: Bloqueio\nDado ${given}\nQuando fecho a compra\nEntão vejo a recusa\n`
  assert.equal(expected(feature(one('um cartão vencido') + one('um estoque zerado'))).length, 2)
  assert.deepEqual(kinds(feature('Cenário: Sem fim\nQuando fecho a compra')), ['no-result'])
  assert.deepEqual(kinds(feature(one('x'), '@wip\n')), ['tentative'])
  assert.deepEqual(kinds(feature(`Cenário: A\nQuando abro\nEntão vejo ${'x '.repeat(2100)}`)), [
    'long',
  ])
  assert.deepEqual(kinds(feature('Cenário: A\nQuando abro\nEntão o token: abc123 aparece')), [
    'redacted',
  ])
  assert.match(feature('Escenario: Comprar\n  Entonces veo el total').gaps.join(' '), /cenários/)
  const fenced = cart(
    '```gherkin\nCenário: Cupom no carrinho\nQuando aplico\nEntão pago menos\n```',
  )
  assert.deepEqual([expected(fenced), fenced.rules[0]?.line], [['pago menos'], 4])
})

const place = (list: Parameters<typeof routes>, markdown: string) =>
  placed(read([routes(...list), doc(markdown)]))

test('the exact name wins, then the longest one, and the address is the last hint', () => {
  const orders: Parameters<typeof routes> = [['/pedidos', 'Pedidos'], ['/pedidos/:id']]
  assert.deepEqual(place(orders, '## Pedidos\n\nA lista deve abrir.'), ['defined /pedidos'])
  assert.deepEqual(place(orders, '## Detalhe do pedido\n\nO total deve aparecer.'), [
    'defined /pedidos/:id',
  ])
  const modules: Parameters<typeof routes> = [
    ['/vendas/pedidos', 'Pedidos'],
    ['/compras/pedidos', 'Pedidos de compra'],
  ]
  assert.deepEqual(place(modules, '## Pedidos\n\nO total deve somar.'), ['defined /vendas/pedidos'])
  assert.deepEqual(place(modules, '## Tela de pedidos de compra\n\nO total deve somar.'), [
    'defined /compras/pedidos',
  ])
  assert.deepEqual(place([['/ordens', 'Compras']], '## Ordens\n\nO total deve somar.'), [
    'defined /ordens',
  ])
})

test('a common word is not a screen, and its subject tells which one it is', () => {
  const list: Parameters<typeof routes> = [['/'], ['/pedidos', 'Pedidos'], ['/pedidos/novo']]
  assert.deepEqual(place(list, '## Cadastro\n\nUm novo fornecedor deve ter CNPJ.'), [
    'question A documentação não diz em qual tela conferir',
  ])
  assert.deepEqual(place(list, '## Vigência\n\nA data de início deve ser anterior.'), [
    'question A documentação não diz em qual tela conferir',
  ])
  assert.deepEqual(place(list, '## Novo pedido\n\nO cliente é obrigatório.'), [
    'defined /pedidos/novo',
  ])
  assert.deepEqual(place(list, '## Início\n\nO resumo deve aparecer.'), ['defined /'])
})

test('a tie is a question, and the headings above the section can settle it', () => {
  const twins: Parameters<typeof routes> = [
    ['/vendas/pedidos', 'Pedidos'],
    ['/compras/pedidos', 'Pedidos'],
  ]
  assert.deepEqual(place(twins, '## Pedidos\n\nO total deve somar.'), [
    'question A documentação não diz em qual tela conferir',
  ])
  const under = read([
    screens,
    doc('# Clientes\n\n## Carrinho\n\n### Cupom\n\nO cupom de clientes deve ter validade.\n'),
  ])
  assert.deepEqual(placed(under), ['defined /carrinho'])
  const both = read([screens, doc('## Clientes e Fornecedores\n\nO nome dos clientes deve abrir.')])
  assert.deepEqual(placed(both), ['defined /clientes'])
})

const operation = (method: string, path: string): Area => ({
  ...{ id: `${method} ${path}`, layer: 'backend', module: 'API', name: path, method, path },
  ...{ detail: `${method} ${path}`, file: 'api.js' },
})
const server = file(
  'server.js',
  'script',
  "const app = express()\napp.get('/itens', list)\napp.post('/itens', add)\napp.get('/filiais', other)\n",
)
const api = (text: string) => read([server, screens, doc(text)])

test('operations listed together share the rule, and another one is a question', () => {
  assert.deepEqual(placed(api('POST /itens e GET /itens devem exigir a filial.')), [
    'defined POST /itens',
    'defined GET /itens',
  ])
  assert.equal(expected(api('`GET/POST /itens` devem exigir a filial.')).length, 2)
  const called = api('POST /itens deve consultar GET /filiais antes de gravar.')
  assert.deepEqual(placed(called), ['defined POST /itens', 'question POST /itens'])
  assert.deepEqual(kinds(called), ['mention'])
  assert.match(ruled(called)[1]?.missing ?? '', /GET \/filiais/)
})

test('an operation that the map does not have never falls on a screen', () => {
  const draft = api('## Carrinho\n\nDELETE /itens deve exigir a filial.')
  assert.deepEqual(kinds(draft), ['place'])
  assert.equal(ruled(draft)[0]?.area, unplacedArea.id)
  assert.match(ruled(draft)[0]?.missing ?? '', /DELETE \/itens, que não está no mapa/)
  const statement: Statement = {
    ...{ text: 'GET /itens/{id}?x=1. deve abrir', file: 'a', title: 'a.md', line: 1 },
    ...{ section: '', origin: 'document' },
  }
  assert.equal(placeOf(statement, [operation('GET', '/itens/:id')])?.path, '/itens/:id')
  assert.equal(placeOf(statement, []), undefined)
})

const known = (over: Partial<KnownRule> = {}): KnownRule => ({
  ...{ id: 'k1', title: 'Cupom', state: 'approved', stale: false, blocked: false, version: '1' },
  ...{ approved: { text: 'O cupom deve dar 10%.', origin: 'a.md' }, observed: [], contests: [] },
  ...{ sources: [], area: 'Carrinho' },
  ...over,
})

test('an approval that expired or was contested is a question and a change', () => {
  const draft = (over: Partial<KnownRule>) => read([screens], { knowledge: [known(over)] })
  assert.deepEqual(expected(draft({})), ['O cupom deve dar 10%.'])
  for (const over of [{ stale: true }, { blocked: true }])
    assert.deepEqual([expected(draft(over)), kinds(draft(over))], [[], ['stale']])
  assert.deepEqual(kinds(draft({ area: 'Entregas' })), ['place'])
  const mark = (over: Partial<KnownRule>) =>
    marksOf(material([], { knowledge: [known(over)] }), sourceGroups)['biblioteca:k1']?.digest
  const observed = [{ text: 'A tela mostra 9%.', origin: 'n.md', stale: false }]
  assert.equal(new Set([mark({}), mark({ stale: true }), mark({ observed })]).size, 3)
})

test('every criterion of a ticket is asked and keeps its name when another one enters', () => {
  const list = Array.from({ length: 25 }, (_, index) => `Avisar o limite ${index}.`)
  const ids = (acceptanceCriteria: string[]) =>
    read([screens], {
      tickets: [{ id: 'SIM-1', title: 'Carrinho', description: '', acceptanceCriteria }],
    }).cases.flatMap((item) => (item.kind === 'asked' ? [item.id] : []))
  assert.equal(ids(list).length, 25)
  assert.deepEqual(ids(['Novo critério.', ...list]).slice(1), ids(list))
  assert.equal(ids(['Igual.', 'Igual.']).length, 1)
})

/** Read a first text, then a second one, as the panel does when a document changes. */
function reread(before: string, after: string) {
  const map = emptyMap('1', [...sourceGroups], 'one')
  const apply = (markdown: string, now: string) => {
    const source = doc(markdown)
    const holds = (key: string, text: string) =>
      key === source.key && fold(plain(source.content)).includes(fold(text))
    return mergeDraft(map, read([screens, source]), holds, now)
  }
  apply(before, 'one')
  const first = map.cases
  return { map, first, result: apply(after, 'two') }
}
const places = (cases: readonly Case[]) =>
  cases.filter((item) => item.state === 'defined').map((item) => item.area)

test('a new screen for a known sentence adds a case and keeps the confirmed one', () => {
  const text = 'O nome é obrigatório para salvar.'
  const one = `## Clientes\n\n${text}\n`
  const { map, first, result } = reread(one, `## Fornecedores\n\n${text}\n\n${one}`)
  assert.equal(result.decisions.length, 0)
  assert.equal(places(first).length, 1)
  assert.equal(new Set(places(map.cases)).size, 2)
  assert.equal(places(map.cases).length, 2)
})

test('breaking the lines of a rule changes nothing, and striking it asks for a decision', () => {
  const rule = 'O cupom não pode passar de 10% do total.'
  const wrapped = reread(`## Carrinho\n\n${rule}`, `## Carrinho\n\n${rule.replace('de ', 'de\n')}`)
  assert.deepEqual([wrapped.map.decisions, wrapped.result.added], [[], 0])
  const struck = reread(`## Carrinho\n\n${rule}`, `## Carrinho\n\n~~${rule}~~`)
  assert.deepEqual(
    struck.map.decisions.map(({ kind, status }) => [kind, status]),
    [['removed', 'pending']],
  )
  assert.equal(places(struck.map.cases).length, 1, 'the confirmed case waits for the person')
})

const shelf = (body: string, heading = '## Empréstimos') =>
  read([
    routes(['/emprestimos', 'Empréstimos'], ['/leitores', 'Leitores']),
    doc(`${heading}\n\n${body}\n`),
  ])

test('the effect of an operation is a rule without a word such as "deve"', () => {
  for (const text of [
    'A renovação adiciona sete dias ao prazo do livro.',
    'Um cancelamento aceito remove a multa e registra o motivo no histórico.',
    'Uma solicitação recusada conserva a fila e a posição do leitor.',
    'O estorno não altera o total de livros do leitor.',
    'O bloqueio leva o cadastro ao status Suspenso e dá fim à fila.',
    'O encerramento confere cada exemplar da sacola do leitor na estante e atualiza a contagem.',
    'O sistema envia um aviso ao leitor.',
    'Ao confirmar a retirada, o exemplar sai da estante.',
    'Após o cancelamento, o exemplar volta para a estante.',
    'The removal clears the queue of the book.',
  ]) {
    const draft = shelf(text)
    assert.deepEqual([expected(draft), placed(draft)], [[text], ['defined /emprestimos']], text)
    assert.deepEqual(draft.gaps, [], text)
  }
})

test('each declaration of a paragraph keeps its own text and line', () => {
  const draft = shelf(
    'A renovação adiciona sete dias.\nA devolução\nencerra o empréstimo. Exceção: a multa em aberto conserva o registro.',
  )
  assert.deepEqual(
    draft.rules.map(({ line, text }) => [line, text]),
    [
      [3, 'A renovação adiciona sete dias.'],
      [4, 'A devolução encerra o empréstimo. Exceção: a multa em aberto conserva o registro.'],
    ],
  )
})

test('a validity and a calculation are rules, and a calendar date is a question', () => {
  for (const text of [
    'A reserva expira em 48 horas.',
    'O desconto vale até o fim do mês.',
    'A carteirinha perde a validade após doze meses.',
    'O saldo é a quantidade de vagas menos as reservas abertas.',
    'O prazo é a soma dos dias de cada renovação.',
  ])
    assert.deepEqual(expected(shelf(text)), [text])
  const dated = shelf('A nova tabela passa a valer em 1º de março de 2027.')
  assert.deepEqual([expected(dated), kinds(dated)], [[], ['dated']])
  assert.deepEqual(expected(shelf('O curso vale a pena.')), [])
  assert.deepEqual(expected(shelf('O plano é o mais simples e rende menos a cada mês.')), [])
})

test('what somebody saw or usually sees is a question, even with a normative word', () => {
  for (const text of [
    'Observamos que a renovação adiciona sete dias.',
    'A renovação geralmente adiciona sete dias.',
    'Hoje a renovação adiciona sete dias.',
    'A renovação atualmente adiciona sete dias.',
    'Aparentemente o leitor só renova uma vez.',
    'Exemplo: a renovação adiciona sete dias.',
  ]) {
    const draft = shelf(text)
    assert.deepEqual([expected(draft), kinds(draft)], [[], ['observed']], text)
  }
  const warning = 'Atenção: a renovação adiciona sete dias.'
  assert.deepEqual(expected(shelf(warning)), [warning])
  for (const heading of ['### Problemas conhecidos', '### Histórico', '### Exemplos']) {
    const draft = shelf(`${heading}\n\nA renovação adiciona sete dias.`)
    assert.deepEqual([expected(draft), kinds(draft)], [[], ['observed']], heading)
  }
  assert.deepEqual(kinds(shelf('Proposta: a renovação adiciona sete dias.')), ['tentative'])
})

test('a description, a person or a thing as subject is a question and never a fact', () => {
  for (const text of [
    'A equipe registra as ocorrências no caderno.',
    'O leitor recebe a senha e altera o cadastro.',
    'O documento registra a história da biblioteca.',
    'A página mostra os livros do dia.',
    'A renovação que o gerente registra segue para o arquivo.',
    'A renovação chega e o gerente registra o motivo.',
    'Ao fechar a sala, a equipe apaga as luzes.',
  ]) {
    const draft = shelf(text)
    assert.deepEqual([expected(draft), kinds(draft)], [[], ['declarative']], text)
    assert.match(ruled(draft)[0]?.missing ?? '', /sem deixar claro/)
  }
})

test('a declaration needs the heading of its screen, not only a name inside it', () => {
  const text = 'A renovação dos leitores adiciona sete dias.'
  const loose = shelf(text, '## Sobre a rede')
  assert.deepEqual([expected(loose), kinds(loose)], [[], ['declarative']])
  assert.equal(loose.rules[0]?.line, 3)
  // The heading above the section also tells the screen.
  assert.deepEqual(expected(shelf(`### Prazos\n\n${text}`)), [text])
})

test('a sentence that nothing classifies is announced with its line', () => {
  const draft = shelf(
    'A biblioteca atende três bairros.\n\nUse a porta lateral.\n\nA sala tem mesas novas.',
  )
  assert.deepEqual(ruled(draft), [])
  assert.deepEqual(draft.gaps, [
    'docs/regras.md: 2 frase(s) que o mapa não reconheceu como regra. Confira as linhas 3, 7.',
  ])
  const many = Array.from({ length: 12 }, (_, index) => `A sala ${index} tem mesas novas.`)
  assert.match(shelf(many.join('\n\n')).gaps.join(' '), /12 frase\(s\).* e mais 2\.$/)
  // The whole document is already a question, so its sentences are not announced again.
  const sketch = shelf('A sala tem mesas novas.', '---\ndraft: true\n---\n## Empréstimos')
  assert.equal(sketch.gaps.length, 1)
})

test('line endings and a byte mark do not change the reading', () => {
  const text = '# Loja\n\n## Carrinho\n\nO cupom não pode\npassar de 10%.\n\nTitulo\n---\n\n***\n'
  const statements = documentStatements([doc(text)])
  assert.equal(statements.length, 1)
  assert.deepEqual(documentStatements([doc(`\uFEFF${text.replaceAll('\n', '\r\n')}`)]), statements)
})
