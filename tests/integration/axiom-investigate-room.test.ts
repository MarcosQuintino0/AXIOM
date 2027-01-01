/** The commands of the room with a real product and without any agent. */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { equip } from '../../src/modules/axiom/investigate/equipment.js'
import { investigate } from '../../src/modules/axiom/investigate/investigate.js'
import { SavedTests } from '../../src/modules/axiom/investigate/saved.js'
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
  const up = await room.command('ambiente', [`${other}..${after}`])
  assert.match(up, new RegExp(`a anterior é ${before.slice(0, 9)}, de onde a entrega saiu`))
  assert.doesNotMatch(up, /novo\.md/)
  assert.match(await room.command('git', ['produto', 'log']), /Repositórios: loja/)
  assert.match(await room.command('git', ['loja', 'log', '--oneline']), /total considera/)
  assert.match(await room.command('git', ['loja', 'grep', '--open=x', 'a']), /só lê/)
  assert.match(await room.command('plano', []), /Comandos: git, ambiente, testar e conferir/)

  write('apoio.mjs', helper)
  write('obs.mjs', withHelper)
  assert.match(await room.command('testar', ['trabalho/obs.mjs']), /1 de 1 verificações falharam/)
  write('parecer.json', {
    tipo: 'chamado',
    entendi: 'obs',
    veredito: 'reprovar',
    resumo: 'A observação sumiu.',
    pedido: [{ exige: 'mostrar', provas: ['obs'] }],
    defeitos: [{ titulo: 'Sumiu', provas: ['obs: observação'] }],
    nao_testado: ['Dois itens iguais'],
  })
  // What may be missing comes once, after the opinion, and asks for nothing when all is proved.
  const first = await room.command('conferir', ['trabalho/parecer.json'])
  assert.match(first, /Você deixou isto em aberto[^]*Dois itens iguais/)
  assert.match(first, /Regras ligadas[^]*observação de cada item precisa aparecer/)
  assert.doesNotMatch(first, /Ainda falta|frete/)
  assert.equal(
    await room.command('conferir', ['trabalho/parecer.json']),
    'Parecer aceito. Termine com uma frase.',
  )
  const [id = ''] = room.keepTests()
  assert.equal(readFileSync(join(saved, id, 'apoio.mjs'), 'utf8'), helper)
})

void test('the memory runs only after the opinion, and shows what this investigation did not see', async (context) => {
  const product = syntheticProduct(context)
  const { saved, root, after } = product
  const tests = new SavedTests(saved)
  const old = join(root, 'antigo')
  mkdirSync(old)
  const keep = (name: string, label: string, code: string) => {
    writeFileSync(join(old, name), code)
    // Only the words and the files matter here, and the memory has no place for a result.
    const step = { n: 1, kind: 'pedido' as const, label, who: 'ana', body: {} }
    const nothing = { error: '', videos: [], born: 0, seeded: 0, started: 0, ended: 0, folder: '' }
    const change = { file: 'servidor.mjs', functions: [], lines: [], added: 1, removed: 1 }
    const title = /\/\/ (.*)/.exec(code)?.[1] ?? name
    const changes = [{ ...change, test: false, generated: false }]
    return tests.keep(join(old, name), title, { steps: [step], checks: [], ...nothing }, changes)
  }
  writeFileSync(join(old, 'apoio.mjs'), helper)
  const lost = keep('obs.mjs', 'GET /itens', withHelper)
  keep(
    'igual.mjs',
    'GET /pronto',
    `// A loja diz que está pronta
export default async ({ pedir, ver }) => ver('pronta', (await pedir('GET /pronto')).corpo.ok, true)
`,
  )
  const { room, write } = await roomOf(product)
  await room.command('ambiente', [after])
  write(
    'total.mjs',
    `// O total considera a quantidade
export default async ({ pedir, ver }) => {
  await pedir('POST /itens', { como: 'ana', corpo: { nome: 'A', preco: 10, quantidade: 2 } })
  const lista = await pedir('GET /itens', { como: 'ana' })
  ver('total', lista.corpo.total, 21)
}
`,
  )
  await room.command('testar', ['trabalho/total.mjs'])
  const opinion = {
    tipo: 'chamado',
    entendi: 'O total ignora a quantidade.',
    veredito: 'aprovar',
    resumo: 'O total está certo.',
    pedido: [{ exige: 'somar', provas: ['total'] }],
    explicacoes: { 'total#2': 'a lista ficou menor' },
  }
  write('parecer.json', opinion)
  const shown = await room.command('conferir', ['trabalho/parecer.json'])
  assert.match(shown, /testes guardados[^]*Total: 2\. Passaram e responderam igual: 1\./)
  assert.match(shown, new RegExp(`guardado-${lost} · A observação continua na lista[^]*obs sumiu`))
  assert.match(shown, new RegExp(`Ainda falta:[^]*Falhou em guardado-${lost}`))
  const provas = [`guardado-${lost}: observação`]
  write('parecer.json', {
    ...opinion,
    veredito: 'reprovar',
    defeitos: [{ titulo: 'A observação sumiu', provas }],
  })
  const last = await room.command('conferir', ['trabalho/parecer.json'])
  assert.match(last, /Parecer aceito/)
  assert.doesNotMatch(last, /guardados de outras/)
  assert.equal(room.results.get(`guardado-${lost}`)?.saved, true)
})

void test('a test chooses another setup of the recipe, with data of its own', async (context) => {
  const product = syntheticProduct(context)
  const { room, write } = await roomOf(product)
  await room.command('ambiente', [])
  const visit = (setup: string) => `// O modo da loja
${setup}
export default async ({ pedir, ver }) => {
  const pronto = await pedir('GET /pronto')
  ver('modo', pronto.corpo.modo ?? 'dia', '${setup ? 'noite' : 'dia'}')
  await pedir('POST /itens', { como: 'ana', corpo: { nome: 'A', preco: 1, quantidade: 1 } })
  ver('itens', (await pedir('GET /itens', { como: 'ana' })).corpo.itens.length, 2)
}
`
  write('dia.mjs', visit(''))
  write('noite.mjs', visit("export const configuracao = 'noite'"))
  write('outra.mjs', visit("export const configuracao = 'tarde'"))
  const both = await room.command('testar', ['trabalho/dia.mjs', 'trabalho/noite.mjs'])
  assert.match(both, /noite · O modo da loja \[noite\]/)
  assert.doesNotMatch(both, /falh/)
  const unknown = await room.command('testar', ['trabalho/outra.mjs'])
  assert.match(unknown, /não tem a configuração "tarde"\. Existem: noite/)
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

void test('a test receives a file, sends it back and never compares its bytes', async (context) => {
  const { room, write } = await roomOf(syntheticProduct(context))
  await room.command('ambiente', [])
  const test = `export default async ({ pedir, ver, mostrar }) => {
  const baixado = await pedir('GET /exportar')
  mostrar('resposta inteira', baixado)
  const { corpo } = await pedir('POST /importar', { corpo: baixado.arquivo })
  ver('os mesmos bytes', corpo.inicio, [80, 75, 0, 255])
}
`
  write('arquivo.mjs', test)
  await room.command('testar', ['trabalho/arquivo.mjs'])
  const result = room.results.get('arquivo')
  assert.equal(result?.after.error, '')
  assert.equal(result?.after.checks[0]?.passed, true)
  assert.equal(result?.after.steps[0]?.body, '[arquivo binário]')
  assert.doesNotMatch(JSON.stringify(result?.after.steps[1]?.body), /"arquivo"/)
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
