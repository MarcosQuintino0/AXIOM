/** The commands of the room with a real product and without any agent. */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { equip } from '../../src/modules/axiom/investigate/equipment.js'
import { investigate } from '../../src/modules/axiom/investigate/investigate.js'
import { git, scriptedAgent, syntheticProduct } from '../support/investigate.js'

type Product = ReturnType<typeof syntheticProduct>

async function roomOf(product: Product) {
  const output = join(product.root, 'saida')
  mkdirSync(output)
  const nothing = { knowledge: undefined, tickets: [] }
  const { recipe, sources, saved } = product
  const { room, folder, close } = await equip({ recipe, sources, saved, output, ...nothing })
  product.closing(close)
  await room.open()
  const write = (name: string, value: string | object) =>
    writeFileSync(
      join(folder, 'trabalho', name),
      typeof value === 'string' ? value : JSON.stringify(value),
    )
  return { room, output, write, close }
}

/** Change each service of the recipe of this test. */
function prepareWith({ recipe }: Product, code: string) {
  const file = join(recipe, 'receita.json')
  // type rationale: the synthetic recipe is written by the support of this test.
  const data = JSON.parse(readFileSync(file, 'utf8')) as { servicos: object[] }
  const preparar = [{ comando: [process.execPath, '-e', code, '{versao}'] }]
  const servicos = data.servicos.map((service) => ({ ...service, preparar }))
  writeFileSync(file, JSON.stringify({ ...data, servicos }))
}

const helper = `export const comprar = (pedir) =>
  pedir('POST /itens', { como: 'ana', corpo: { nome: 'A', preco: 10, quantidade: 2, obs: 'frágil' } })
`
const withHelper = `// A observação continua na lista
import { comprar } from './apoio.mjs'
export default async ({ pedir, ver }) => {
  await comprar(pedir)
  const lista = await pedir('GET /itens', { como: 'ana' })
  ver('observação', lista.corpo.itens[1].obs, 'frágil')
}
`

void test('a delivery is compared with the place where it began, and its proof keeps the helper', async (context) => {
  const product = syntheticProduct(context)
  const { product: original, before, after, saved } = product
  git(original, 'checkout', '-q', '-b', 'outra', before)
  writeFileSync(join(original, 'docs', 'novo.md'), '# Outra entrega\n')
  git(original, 'add', '-A')
  git(original, 'commit', '-qm', 'outra entrega')
  const other = git(original, 'rev-parse', 'HEAD')
  git(original, 'checkout', '-q', 'main')
  const { room, write } = await roomOf(product)
  write('plano.json', { tipo: 'chamado', entendi: 'obs', exige: ['mostrar', 'guardar'] })
  // What changed is part of the plan, so the versions come first.
  assert.match(
    await room.command('plano', ['trabalho/plano.json']),
    /Rode `ambiente` com a entrega/,
  )
  // Without the previous version nobody knows what changed, so this plan is not enough later.
  await room.command('ambiente', [after, '--sem-anterior'])
  assert.match(await room.command('plano', ['trabalho/plano.json']), /Plano aceito/)
  const up = await room.command('ambiente', [`${other}..${after}`])
  write('parecer.json', { veredito: 'aprovar', resumo: 'Certo.' })
  assert.match(
    await room.command('conferir', ['trabalho/parecer.json']),
    /Entregue o plano antes do parecer/,
  )
  assert.match(up, new RegExp(`a anterior é ${before.slice(0, 9)}, de onde a entrega saiu`))
  assert.doesNotMatch(up, /novo\.md/)
  assert.match(await room.command('git', ['produto', 'log']), /Repositórios: loja/)
  assert.match(await room.command('git', ['loja', 'log', '--oneline']), /total considera/)
  assert.match(await room.command('git', ['loja', 'grep', '--open=x', 'a']), /só lê/)

  await room.command('plano', ['trabalho/plano.json'])
  write('plano.json', { tipo: 'conferencia', entendi: 'obs', exige: ['mostrar', 'guardar'] })
  await room.command('plano', ['trabalho/plano.json'])
  write('plano.json', { tipo: 'chamado', entendi: 'obs', exige: ['mostrar'] })
  await room.command('plano', ['trabalho/plano.json'])
  write('apoio.mjs', helper)
  write('obs.mjs', withHelper)
  assert.match(await room.command('testar', ['trabalho/obs.mjs']), /1 de 1 verificações falharam/)
  const answers = Object.fromEntries(
    (room.plan?.items ?? []).map(({ id }) => [id, { provas: ['obs'], nota: 'visto' }]),
  )
  const opinion = {
    veredito: 'reprovar',
    resumo: 'A observação sumiu.',
    itens: answers,
    defeitos: [{ titulo: 'Sumiu', provas: ['obs: observação'] }],
    diferencas: { 'obs#2': 'defeito' },
  }
  write('parecer.json', opinion)
  assert.match(await room.command('conferir', ['trabalho/parecer.json']), /exigia "guardar"/)
  write('parecer.json', { ...opinion, duvidas: { plano: 'é o mesmo item' } })
  assert.equal(
    await room.command('conferir', ['trabalho/parecer.json']),
    'Parecer aceito. Termine com uma frase.',
  )
  const [id = ''] = room.keepTests()
  assert.equal(readFileSync(join(saved, id, 'apoio.mjs'), 'utf8'), helper)
})

void test('a version that does not build stops the other one and leaves nothing behind', async (context) => {
  const product = syntheticProduct(context)
  prepareWith(
    product,
    "process.argv[1] === 'entregue' ? process.exit(3) : setTimeout(() => {}, 60000)",
  )
  const { room, output, write, close } = await roomOf(product)
  write('nada.mjs', 'export default async () => {}\n')
  const began = Date.now()
  // The versions go up while the investigator reads, so the first test is the one that tells.
  assert.match(await room.command('ambiente', []), /As duas versões estão subindo/)
  assert.match(await room.command('testar', ['trabalho/nada.mjs']), /NÃO FUNCIONOU.*na entregue/s)
  assert.ok(Date.now() - began < 30_000)
  assert.deepEqual(await close(), [])
  assert.deepEqual(readdirSync(output), ['provas'])
})

void test('a date of the first start is the same in both versions, even when one builds slower', async (context) => {
  const product = syntheticProduct(context)
  prepareWith(product, "setTimeout(() => {}, process.argv[1] === 'anterior' ? 4000 : 0)")
  const { room, write } = await roomOf(product)
  await room.command('ambiente', [])
  // Each version has its own port, which a printed address also shows.
  const test = `export default async ({ pedir, mostrar, url }) => {
  await pedir('GET /inicio')
  mostrar('endereço', { link: url + '/itens/1' })
}
`
  write('inicio.mjs', test)
  await room.command('testar', ['trabalho/inicio.mjs'])
  const result = room.results.get('inicio')
  assert.match(JSON.stringify(result?.after.steps[0]?.body), /criadoEm/)
  assert.match(JSON.stringify(result?.after.steps[1]?.body), /http:\/\/\w+\/itens\/1/)
  assert.deepEqual(result?.differences, [])
})

void test('cancelling ends a test in the middle at once', async (context) => {
  const product = syntheticProduct(context)
  const controller = new AbortController()
  const output = join(product.root, 'saida')
  const endless = `export default async ({ pedir }) => {
  await pedir('GET /itens')
  await new Promise((done) => setTimeout(done, 120000))
}
`
  let began = 0
  const agent = scriptedAgent(async (_message, run) => {
    await run('ambiente')
    writeFileSync(join(output, 'sala', 'trabalho', 'sem-fim.mjs'), endless)
    setTimeout(() => {
      began = Date.now()
      controller.abort()
    }, 1500)
    await run('testar', 'trabalho/sem-fim.mjs')
  })
  const nothing = { knowledge: undefined, tickets: [] }
  const { recipe, sources, saved } = product
  await investigate(
    { product: 'loja', request: 'Procure', recipe, sources, saved, output, ...nothing },
    { launcher: agent, signal: controller.signal },
  )
  assert.ok(Date.now() - began < 20_000)
  assert.equal(existsSync(join(output, 'bancada')), false)
  await assert.rejects(
    investigate(
      { product: 'loja', request: 'x', recipe, sources, saved, output: output + '2', ...nothing },
      { launcher: agent, signal: controller.signal },
    ),
    /abort/i,
  )
})
