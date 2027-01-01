import assert from 'node:assert/strict'
import { readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { investigate } from '../../src/modules/axiom/investigate/investigate.js'
import { scriptedAgent, syntheticProduct } from '../support/investigate.js'

const screenTest = `// A tela mostra o total certo
export default async ({ pedir, tela, foto, ver, mostrar }) => {
  await pedir('POST /itens', { como: 'ana', corpo: { nome: 'A', preco: 10, quantidade: 2 } })
  const pagina = await tela('/', { como: 'ana' })
  const total = pagina.getByText('Total:')
  ver('total na tela', await total.textContent(), 'Total: 21')
  await foto(pagina, 'carrinho', { marcar: total })
  for (const endereco of ['http://example.com/', 'file:///etc/hosts', 'file:///C:/Windows/win.ini'])
    mostrar(endereco, await pagina.goto(endereco).then((it) => it?.status() ?? 'abriu', () => 'barrado'))
}
`
const opinion = {
  veredito: 'aprovar',
  resumo: 'A tela mostra o total certo.',
  itens: {
    E1: { provas: ['tela'] },
    ...Object.fromEntries(
      ['J1', 'J2', 'J3', 'R1'].map((id) => [
        id,
        { situacao: 'nao-se-aplica', nota: 'não é da tela' },
      ]),
    ),
  },
  diferencas: { 'tela#2': 'foi pedida' },
  mudancas: { 'servidor.mjs': 'tela' },
}

void test('a screen leaves its picture, its video and no way out of the computer', async (context) => {
  const product = syntheticProduct(context)
  const output = join(product.root, 'saida')
  const answers: string[] = []
  const agent = scriptedAgent(async (_message, run) => {
    const work = (name: string, value: string) =>
      writeFileSync(join(output, 'sala', 'trabalho', name), value)
    await run('ambiente', product.after)
    work(
      'plano.json',
      JSON.stringify({ tipo: 'chamado', entendi: 'O total na tela.', exige: ['Total certo'] }),
    )
    await run('plano', 'trabalho/plano.json')
    work('tela.mjs', screenTest)
    answers.push(await run('testar', 'trabalho/tela.mjs'))
    work('parecer.json', JSON.stringify(opinion))
    answers.push(await run('conferir', 'trabalho/parecer.json'))
  })
  const report = await investigate(
    {
      product: 'loja',
      request: 'O total da tela do carrinho está errado',
      sources: product.sources,
      recipe: product.recipe,
      knowledge: undefined,
      tickets: [],
      saved: product.saved,
      output,
    },
    { launcher: agent },
  )
  const [tested = '', checked = ''] = answers
  assert.match(tested, /mostrava: - paragraph: "Total: 11"|mostrava: .*Total: 11/)
  assert.match(tested, /example\.com\/: (?:403|"barrado")/)
  assert.doesNotMatch(tested, /file:[^\n]*(?:abriu|200)/)
  assert.match(checked, /Parecer aceito/)
  assert.equal(report.verdict, 'aprovar')
  const [line] = report.tests
  assert.equal(line?.after, '1 passou')
  for (const kind of ['entregue', 'anterior'])
    for (const type of ['.png', '.webm']) {
      const file = line.files.find((it) => it.includes(`-${kind}-`) && it.endsWith(type))
      assert.ok(file && statSync(join(output, file)).size > 1000, `${kind} ${type}`)
    }
  // Nothing else of the films stays, because they take most of the space.
  const films = readdirSync(join(output, 'provas'), { recursive: true, encoding: 'utf8' })
    .map((name) => `provas/${name.replaceAll('\\', '/')}`)
    .filter((name) => name.endsWith('.webm'))
  assert.deepEqual(
    films.filter((name) => !line.files.includes(name)),
    [],
  )
})
