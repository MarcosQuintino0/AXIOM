import assert from 'node:assert/strict'
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { investigate } from '../../src/modules/axiom/investigate/investigate.js'
import { proveRecipe } from '../../src/modules/axiom/investigate/prove.js'
import { checkRecipe } from '../../src/modules/axiom/investigate/recipe.js'
import { reportText } from '../../src/modules/axiom/investigate/report-text.js'
import { SavedTests } from '../../src/modules/axiom/investigate/saved.js'
import { scriptedAgent, syntheticProduct } from '../support/investigate.js'

const totalTest = `// O total considera a quantidade
export default async ({ pedir, ver }) => {
  await pedir('POST /itens', { como: 'ana', corpo: { nome: 'A', preco: 10, quantidade: 2, obs: 'frágil' } })
  const lista = await pedir('GET /itens', { como: 'ana' })
  ver('total', lista.corpo.total, 21)
  ver('observação continua na lista', lista.corpo.itens[1].obs, 'frágil', 'docs/regras.md')
}
`
const lost = {
  titulo: 'A observação sumiu da lista',
  efeito: 'Quem comprou não vê a observação.',
  gravidade: 'grave',
  regra: 'a observação de cada item precisa aparecer',
  provas: ['total: observação continua na lista'],
}
const opinion = (changes: object) => ({
  tipo: 'chamado',
  entendi: 'O total ignora a quantidade.',
  veredito: 'reprovar',
  resumo: 'O total foi corrigido, mas a observação sumiu.',
  pedido: [{ exige: 'Somar preço vezes quantidade', provas: ['total: total'] }],
  alcance: [
    {
      onde: 'Carrinho',
      profundidade: 'raso',
      porque: 'Só a soma muda.',
      arquivos: ['servidor.mjs'],
      provas: ['total'],
    },
  ],
  defeitos: [lost],
  ...changes,
})

void test('one click finds the lost field, proves it and keeps the test for the future', async (context) => {
  const product = syntheticProduct(context)
  const answers: string[] = []
  const agent = scriptedAgent(async (message, run) => {
    const work = (name: string, value: string) =>
      writeFileSync(join(product.root, 'saida', 'sala', 'trabalho', name), value)
    if (message.includes('## O pedido')) {
      answers.push(await run('ambiente', product.after))
      work('total.mjs', totalTest)
      answers.push(await run('testar', 'trabalho/total.mjs'))
      work('parecer.json', JSON.stringify(opinion({ veredito: 'aprovar' })))
    } else work('parecer.json', JSON.stringify(opinion({})))
    answers.push(await run('conferir', 'trabalho/parecer.json'))
  })
  const report = await investigate(
    {
      product: 'loja',
      request: 'O total do carrinho está errado',
      sources: product.sources,
      recipe: product.recipe,
      knowledge: undefined,
      tickets: [{ code: 'I-1', text: 'chamado antigo' }],
      saved: product.saved,
      output: join(product.root, 'saida'),
    },
    { launcher: agent },
  )
  const [environment = '', tested = '', refused = '', accepted = ''] = answers
  assert.match(environment, /servidor\.mjs/)
  assert.match(environment, /somar/)
  // Before the opinion, nothing says what to test.
  assert.doesNotMatch(environment + tested, /observação de cada item/)
  assert.match(refused, /observação de cada item/)
  assert.doesNotMatch(refused, /frete/)
  assert.match(tested, /obs sumiu/)
  assert.doesNotMatch(tested, /hora/)
  assert.match(refused, /o veredito é reprovar/)
  assert.match(accepted, /^Parecer aceito/)
  assert.equal(report.verdict, 'reprovar')
  assert.deepEqual(
    report.defects.map(({ origin, evidence }) => [origin, evidence?.before, evidence?.after]),
    [['entrega', 'frágil', null]],
  )
  assert.match(reportText(report), /novo, nasceu nesta entrega/)
  assert.deepEqual(report.turnedOff, ['envio de e-mail'])
  const output = join(product.root, 'saida')
  assert.ok(existsSync(join(output, 'parecer.md')))
  assert.ok(!existsSync(join(output, 'sala')) && !existsSync(join(output, 'bancada')))
  assert.deepEqual(readdirSync(product.product).toSorted(), ['.git', 'docs', 'servidor.mjs'])
  const [kept] = new SavedTests(product.saved).list()
  assert.equal(kept?.title, 'O total considera a quantidade')
  assert.doesNotMatch(
    readFileSync(join(product.saved, kept.id, 'nota.json'), 'utf8'),
    /pass|falhou/,
  )
})

void test('without proof the opinion is never an approval', async (context) => {
  const product = syntheticProduct(context)
  let asked = 0
  const agent = scriptedAgent(() => {
    asked += 1
    return Promise.resolve()
  })
  const report = await investigate(
    {
      product: 'loja',
      request: 'Procure bugs no carrinho',
      sources: product.sources,
      recipe: join(product.root, 'nenhuma'),
      knowledge: undefined,
      tickets: [],
      saved: product.saved,
      output: join(product.root, 'saida'),
    },
    { launcher: agent },
  )
  assert.equal(report.verdict, 'inconclusivo')
  assert.equal(asked, 2, 'the same pending list is not asked twice')
  assert.deepEqual(new SavedTests(product.saved).list(), [])
})

void test('a recipe is proved without any agent, and a wrong one says what stopped it', async (context) => {
  const { recipe, sources, root } = syntheticProduct(context)
  const good = await proveRecipe({ recipe, sources })
  assert.match(good.text, /Segunda partida do estado inicial/)
  assert.equal(good.works, true, good.text)
  const wrong = join(root, 'receita-errada')
  cpSync(recipe, wrong, { recursive: true })
  const file = join(wrong, 'receita.json')
  const mistakes: [string, string, RegExp][] = [
    ['servidor.mjs', 'nao-existe.mjs', /não subiu/],
    ['"DADOS":"{dados}"', '"DADOS":"{receita}"', /nada ficou na pasta \{dados\}/],
    ['"privado":"/itens",', '', /não dá para provar que o login funciona/],
    ['"privado":"/itens"', '"privado":"/pronto"', /a rota privada recusa: obtido false/],
  ]
  const original = readFileSync(file, 'utf8')
  for (const [from, to, why] of mistakes) {
    writeFileSync(file, original.replace(from, to))
    const bad = await proveRecipe({ recipe: wrong, sources })
    assert.equal(bad.works, false)
    assert.match(bad.text, why)
  }
  // A setup of its own that does not come up is a mistake of the recipe as well.
  const more = '"configuracoes":{"quebrada":{"descricao":"x","ambiente":{"PORTA":"x"}},'
  writeFileSync(file, original.replace('"configuracoes":{', more))
  const setup = await proveRecipe({ recipe: wrong, sources })
  assert.equal(setup.works, false)
  assert.match(setup.text, /Configuração quebrada:\nNÃO FUNCIONOU/)
  assert.equal((await proveRecipe({ recipe: root, sources })).works, false)
  assert.throws(() => checkRecipe({ restaurar: [] }, recipe), /"restaurar" não é um campo/)
})
