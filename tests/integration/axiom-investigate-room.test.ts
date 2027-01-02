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

/** What the delivery of the synthetic product changes, so that its old tests come back. */
const touched = [
  {
    repository: 'loja',
    file: 'servidor.mjs',
    functions: [],
    data: [],
    lines: [],
    added: 1,
    removed: 1,
    test: false,
    generated: false,
  },
]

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
    defeitos: [{ titulo: 'Sumiu', gravidade: 'grave', regra: 'x', provas: ['obs: observação'] }],
    alcance: [
      {
        onde: 'Carrinho',
        profundidade: 'raso',
        porque: 'Só a soma muda.',
        arquivos: ['servidor.mjs'],
        provas: ['obs'],
      },
    ],
    nao_testado: ['Dois itens iguais'],
  })
  // What may be missing comes once, after the opinion, and asks for nothing when all is proved.
  const first = await room.command('conferir', ['trabalho/parecer.json'])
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
    const title = /\/\/ (.*)/.exec(code)?.[1] ?? name
    return tests.keep(join(old, name), title, { steps: [step], checks: [], ...nothing }, touched)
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
    alcance: [
      {
        onde: 'Carrinho',
        profundidade: 'raso',
        porque: 'Só a soma muda.',
        arquivos: ['servidor.mjs'],
        provas: ['total'],
      },
    ],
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
    defeitos: [{ titulo: 'A observação sumiu', gravidade: 'grave', regra: 'x', provas }],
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

void test('data created in the previous version is opened by both, as after an update', async (context) => {
  const product = syntheticProduct(context)
  const { room, write } = await roomOf(product)
  const old = `// Um item antigo continua com a observação
export const antes = async ({ pedir }) => {
  const { corpo } = await pedir('POST /itens', { como: 'ana', corpo: { nome: 'A', preco: 1, quantidade: 1, obs: 'frágil' } })
  return { id: corpo.id }
}
export default async ({ pedir, ver, antigo }) => {
  const { corpo } = await pedir('GET /itens', { como: 'ana' })
  ver('o item antigo está na lista', corpo.itens.length, antigo.id)
  ver('observação', corpo.itens.at(-1).obs, 'frágil')
}
`
  write('antigo.mjs', old)
  await room.command('ambiente', ['HEAD', '--sem-anterior'])
  const alone = await room.command('testar', ['trabalho/antigo.mjs'])
  assert.match(alone, /`antes` precisa da versão anterior/)
  await room.command('ambiente', [product.after])
  const text = await room.command('testar', ['trabalho/antigo.mjs'])
  assert.match(text, /anterior: 2 verificações passaram/)
  assert.match(text, /entregue: 1 de 2 verificações falharam[^]*observação: obtido null/)
  const steps = room.results.get('antigo')?.after.steps.map(({ n, label }) => [n, label])
  assert.deepEqual(steps, [
    [1, 'POST /itens'],
    [2, 'GET /itens'],
  ])
  write('parado.mjs', old.replace('return { id: corpo.id }', "throw new Error('sem item')"))
  const stopped = await room.command('testar', ['trabalho/parado.mjs'])
  assert.match(stopped, /PAROU: linha 4: sem item[^]*Parou no mesmo lugar nas duas versões/)
  // What only breaks when the delivered version opens the old data is a defect with proof.
  write('formato.mjs', old.replaceAll('frágil', 'formato antigo'))
  const broken = await room.command('testar', ['trabalho/formato.mjs'])
  assert.match(broken, /entregue: 1 de 1 verificações falharam[^]*não abriu[^]*registro antigo sem/)
  const opens = 'formato: o sistema abre com os dados da versão anterior'
  const opinion = {
    tipo: 'chamado',
    entendi: 'dado antigo',
    veredito: 'reprovar',
    resumo: 'Não abre com dado antigo.',
    pedido: [{ exige: 'abrir', nota: 'não abre' }],
    alcance: [
      {
        onde: 'Carrinho',
        profundidade: 'raso',
        porque: 'Só a soma muda.',
        arquivos: ['codigo/loja/'],
        provas: ['formato'],
      },
    ],
    defeitos: [{ titulo: 'Não abre', gravidade: 'grave', regra: 'x', provas: [opens] }],
    explicacoes: { reproducao: 'ninguém reclamou' },
    descartados: { antigo: 'outro assunto', parado: 'parou' },
  }
  const checked = (more: object) => {
    write('parecer.json', { ...opinion, ...more })
    return room.command('conferir', ['trabalho/parecer.json'])
  }
  // A suspicion cannot leave in silence, because nothing ran since it was written.
  assert.match(await checked({ suspeitas: ['Ordem trocada'] }), /Falta testar[^]*"Ordem trocada"/)
  for (const time of [1, 2])
    assert.match(await checked({}), /sem nenhum teste novo: "Ordem trocada"/, String(time))
  const why = { ...opinion.explicacoes, 'saiu das suspeitas': 'o chamado pede essa ordem' }
  assert.match(await checked({ explicacoes: why }), /Parecer aceito/)
  // The next test starts again from the initial data.
  write(
    'limpo.mjs',
    `export default async ({ pedir, ver }) =>
  ver('itens', (await pedir('GET /itens', { como: 'ana' })).corpo.itens.length, 1)
`,
  )
  assert.match(await room.command('testar', ['trabalho/limpo.mjs']), /entregue: 1 verificações/)
})

/** A setup that never answers, because the service cannot even open. */
function brokenSetup({ recipe }: Product) {
  const file = join(recipe, 'receita.json')
  // type rationale: the synthetic recipe is written by the support of this test.
  const data = JSON.parse(readFileSync(file, 'utf8')) as { configuracoes: object }
  const quebrada = { descricao: 'não abre', ambiente: { PORTA: 'x' } }
  const configuracoes = { ...data.configuracoes, quebrada }
  writeFileSync(file, JSON.stringify({ ...data, configuracoes }))
}

void test('an old test that cannot run stops nobody, and the memory waits for the first test', async (context) => {
  const product = syntheticProduct(context)
  brokenSetup(product)
  const ready = (title: string, setup: string) => `// ${title}
export const configuracao = '${setup}'
export default async ({ pedir, ver }) => ver('${title}', (await pedir('GET /pronto')).status, 200)
`
  const old = join(product.root, 'antigo')
  mkdirSync(old)
  const moments = { videos: [], born: 0, seeded: 0, started: 0, ended: 0, folder: '', error: '' }
  for (const [title, setup] of [
    ['loja pronta no estoque', 'estoque'],
    ['loja pronta quebrada', 'quebrada'],
    ['loja pronta de noite', 'noite'],
  ] as const) {
    const file = join(old, `${setup}.mjs`)
    writeFileSync(file, ready(title, setup))
    const step = { n: 1, kind: 'pedido' as const, label: `GET /pronto ${setup}`, who: '', body: {} }
    const ran = { steps: [step], checks: [], ...moments }
    new SavedTests(product.saved).keep(file, title, ran, touched)
  }
  // A note that was cut in the middle is not a test.
  mkdirSync(join(product.saved, 'cortada'))
  writeFileSync(join(product.saved, 'cortada', 'nota.json'), '{"id":"cortada","title":"lo')
  const { room, write } = await roomOf(product)
  await room.command('ambiente', [])
  write('parecer.json', {
    tipo: 'chamado',
    entendi: 'Ver se a loja pronta abre.',
    veredito: 'aprovar',
    resumo: 'Certo.',
    pedido: [{ exige: 'loja pronta', provas: ['pronta'] }],
    alcance: [
      {
        onde: 'Carrinho',
        profundidade: 'raso',
        porque: 'Só a soma muda.',
        arquivos: ['servidor.mjs'],
        nota: 'não muda a abertura',
      },
    ],
    explicacoes: { reproducao: 'ninguém reclamou' },
  })
  const early = await room.command('conferir', ['trabalho/parecer.json'])
  assert.match(early, /o teste pronta não rodou/)
  assert.doesNotMatch(early, /guardados|uma vez só/)
  write('pronta.mjs', ready('loja pronta', 'noite'))
  write('loja pronta.mjs', ready('loja pronta', 'noite'))
  assert.match(await room.command('testar', ['trabalho/loja pronta.mjs']), /só letras, números/)
  await room.command('testar', ['trabalho/pronta.mjs'])
  const shown = await room.command('conferir', ['trabalho/parecer.json'])
  assert.match(shown, /Total: 3\. Passaram e responderam igual: 1\./)
  assert.match(shown, /não chegaram ao fim[^]*não tem a configuração "estoque"/)
  assert.match(shown, /loja pronta quebrada: O serviço loja não subiu/)
  assert.match(await room.command('conferir', ['trabalho/parecer.json']), /Parecer aceito/)
  const accepted = room.opinion
  write('menor.json', { tipo: 'chamado', entendi: 'x', veredito: 'inconclusivo', resumo: 'x' })
  assert.match(
    await room.command('conferir', ['trabalho/menor.json']),
    /exigia "loja pronta", e este não exige mais/,
  )
  assert.notEqual(room.opinion, accepted)
  await room.command('conferir', ['trabalho/parecer.json'])
  assert.deepEqual(room.pending, [])
  // The one that ran again is the same test, and what never ran stays as it was.
  room.keepTests()
  assert.equal(new SavedTests(product.saved).list().length, 4)
})

void test('without a previous version nothing is compared, and another delivery starts again', async (context) => {
  const product = syntheticProduct(context)
  const { room, write, output } = await roomOf(product)
  write(
    'pronta.mjs',
    "export default async ({ pedir, ver }) => ver('pronta', (await pedir('GET /pronto')).status, 200)\n",
  )
  assert.match(await room.command('ambiente', ['HEAD', '--sem-anterior']), /Só a versão entregue/)
  const alone = await room.command('testar', ['trabalho/pronta.mjs'])
  assert.match(alone, /Sem versão anterior para comparar/)
  assert.equal(room.results.get('pronta')?.before, undefined)
  assert.deepEqual(
    room.deliveries.map(({ before }) => before),
    [undefined],
  )
  const first = readdirSync(join(output, 'bancada'))
  assert.match(await room.command('ambiente', [product.after]), /As duas versões estão subindo/)
  assert.equal(room.results.size, 0)
  assert.match(await room.command('testar', ['trabalho/pronta.mjs']), /responderam igual/)
  assert.equal(readdirSync(join(output, 'bancada')).length, first.length + 2)
})

void test('closing with another setup on the way opens nothing else', async (context) => {
  const product = syntheticProduct(context)
  const { room, output, write, close } = await roomOf(product)
  await room.command('ambiente', [])
  write(
    'sem-fim.mjs',
    `export default async ({ pedir }) => {
  await pedir('GET /pronto')
  await new Promise((done) => setTimeout(done, 120000))
}
`,
  )
  write(
    'noite.mjs',
    "export const configuracao = 'noite'\nexport default async ({ pedir }) => void (await pedir('GET /pronto'))\n",
  )
  const running = room.command('testar', ['trabalho/sem-fim.mjs', 'trabalho/noite.mjs'])
  const provas = join(output, 'provas')
  const begun = () =>
    existsSync(provas) ? readdirSync(provas, { recursive: true }).filter(isTask).length : 0
  // The endless test is running in both versions, and the other one waits for its turn.
  while (begun() < 2) await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(await close(), [])
  assert.match(await running, /A investigação foi encerrada/)
  assert.deepEqual(readdirSync(output), ['provas'])
  assert.deepEqual(
    readdirSync(provas).filter((name) => name.includes('noite')),
    [],
  )
})
const isTask = (path: string | Buffer) => String(path).endsWith('tarefa.json')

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
