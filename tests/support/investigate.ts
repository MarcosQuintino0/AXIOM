/** A synthetic product with two versions, and an agent that follows a script instead of a model. */
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import type { TestContext } from 'node:test'

import type { Launcher } from '../../src/modules/axiom/advisor.js'

/** Git of the synthetic product, with an author of its own. */
export const git = (folder: string, ...args: string[]) =>
  execFileSync('git', ['-C', folder, ...args], {
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'QA',
      GIT_AUTHOR_EMAIL: 'qa@exemplo.test',
      GIT_COMMITTER_NAME: 'QA',
      GIT_COMMITTER_EMAIL: 'qa@exemplo.test',
    },
  }).trim()

/** A list of items in memory and in one file. `total` is right only in the delivered version. */
const server = (delivered: boolean) => `import { createServer } from 'node:http'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
const file = process.env.DADOS + '/itens.json'
// A product writes its first records when it opens for the first time.
const first = process.env.DADOS + '/inicio.json'
if (!existsSync(first)) writeFileSync(first, JSON.stringify({ criadoEm: new Date().toISOString() }))
const itens = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []
${delivered ? "// The delivered version does not know how to read one kind of old record.\nif (itens.some(({ obs }) => obs === 'formato antigo')) throw new Error('registro antigo sem migração')" : ''}
export function somar(lista) {
  ${delivered ? 'return lista.reduce((soma, item) => soma + item.preco * item.quantidade, 0)' : 'return lista.reduce((soma, item) => soma + item.preco, 0)'}
}
export function listar(lista) {
  ${delivered ? 'return { itens: lista.map(({ nome, preco, quantidade }) => ({ nome, preco, quantidade })), total: somar(lista), hora: Date.now() + Math.random() }' : 'return { itens: lista, total: somar(lista), hora: Date.now() + Math.random() }'}
}
createServer(async (request, response) => {
  const reply = (status, body) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
  if (request.url === '/pronto') return reply(200, { ok: true, modo: process.env.MODO })
  if (request.url === '/inicio') return reply(200, JSON.parse(readFileSync(first, 'utf8')))
  if (request.url === '/exportar') return response.writeHead(200, { 'content-type': 'application/zip' }).end(Buffer.from([80, 75, 0, 255, ...String(Date.now() + Math.random()).split('').map(Number)]))
  if (request.url === '/importar') {
    const parts = []
    for await (const part of request) parts.push(part)
    return reply(200, { inicio: [...Buffer.concat(parts).subarray(0, 4)] })
  }
  if (request.url === '/') return response.writeHead(200, { 'content-type': 'text/html' }).end('<h1>Carrinho</h1><p>Total: ' + somar(itens) + '</p>')
  if (!request.headers.authorization) return reply(401, { erro: 'entre' })
  if (request.method === 'GET') return reply(200, listar(itens))
  let text = ''
  for await (const part of request) text += part
  const item = JSON.parse(text)
  if (!(item.quantidade > 0)) return reply(400, { erro: 'quantidade' })
  itens.push({ id: itens.length + 1, obs: '', ...item })
  writeFileSync(file, JSON.stringify(itens))
  return reply(201, itens.at(-1))
}).listen(Number(process.env.PORTA), '127.0.0.1')
`

const support = `export const semear = async ({ pedir }) => {
  const { status } = await pedir('POST /itens', { cabecalhos: { authorization: 'semente' }, corpo: { nome: 'Inicial', preco: 1, quantidade: 1 } })
  if (status !== 201) throw new Error('semente recusada')
}
export const entrar = async (_kit, pessoa) => ({ authorization: pessoa })
export const entrarNaTela = async () => {}
`

/** Repository with two commits, recipe and empty folders. Everything is removed at the end. */
export function syntheticProduct(test: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'axiom-investigar-'))
  // What a test opened inside the folder closes first, or else Windows would not remove it.
  const open: (() => Promise<unknown>)[] = []
  test.after(async () => {
    for (const close of open) await close()
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  })
  const product = join(root, 'produto')
  const recipe = join(root, 'receita')
  for (const folder of [join(product, 'docs'), recipe]) mkdirSync(folder, { recursive: true })
  git(product, 'init', '-q', '-b', 'main')
  git(product, 'config', 'core.autocrlf', 'false')
  writeFileSync(
    join(product, 'docs', 'regras.md'),
    '# Carrinho\n\nAo listar os itens, a observação de cada item precisa aparecer para quem comprou.\n\n# Entrega\n\nO frete depende somente da cidade e nunca do peso do pacote enviado.\n',
  )
  writeFileSync(join(product, 'servidor.mjs'), server(false))
  git(product, 'add', '-A')
  git(product, 'commit', '-qm', 'versão inicial')
  const before = git(product, 'rev-parse', 'HEAD')
  writeFileSync(join(product, 'servidor.mjs'), server(true))
  git(product, 'commit', '-qam', 'total considera a quantidade')
  const after = git(product, 'rev-parse', 'HEAD')
  writeFileSync(
    join(recipe, 'receita.json'),
    JSON.stringify({
      descricao: 'Carrinho de compras.',
      servicos: [
        {
          nome: 'loja',
          repositorio: 'exemplo/loja',
          subir: [process.execPath, '{copia}/servidor.mjs'],
          pronto: '/pronto',
          ambiente: { PORTA: '{porta}', DADOS: '{dados}' },
        },
      ],
      pessoas: { ana: 'cliente' },
      configuracoes: { noite: { descricao: 'loja à noite', ambiente: { MODO: 'noite' } } },
      privado: '/itens',
      desligado: ['envio de e-mail'],
    }),
  )
  writeFileSync(join(recipe, 'apoio.mjs'), support)
  return {
    root,
    /** Close this before the folder is removed. */
    closing: (close: () => Promise<unknown>) => void open.push(close),
    product,
    recipe,
    before,
    after,
    saved: join(root, 'guardados'),
    sources: [{ name: 'exemplo/loja', folder: product }],
  }
}

type Say = (message: string, run: (...args: string[]) => Promise<string>) => Promise<void>

/** A client that runs the script with the real command of the room, once for each message. */
export const scriptedAgent =
  (say: Say, outcome: Record<string, unknown> = {}): Launcher =>
  ({ cwd }) => {
    const stdin = new PassThrough()
    const stdout = new PassThrough()
    const stderr = new PassThrough()
    const closed: ((code: number | null) => void)[] = []
    let dead = false
    const run = (...args: string[]) =>
      new Promise<string>((done) => {
        const child = spawn(process.execPath, ['axiom.mjs', ...args], { cwd })
        let text = ''
        child.stdout.setEncoding('utf8').on('data', (data: string) => (text += data))
        child.on('close', () => done(text))
      })
    const answer = async (line: string) => {
      // type rationale: the client under test writes this message.
      const { message } = JSON.parse(line) as { message: { content: string } }
      await say(message.content, run)
      if (dead) return
      const result = { type: 'result', subtype: 'success', num_turns: 2, total_cost_usd: 0.1 }
      stdout.write(JSON.stringify({ ...result, ...outcome }) + '\n')
    }
    let turn = Promise.resolve()
    stdin.setEncoding('utf8').on('data', (data: string) => {
      for (const line of data.split('\n').filter(Boolean)) turn = turn.then(() => answer(line))
    })
    const close = () => void turn.then(() => closed.forEach((listener) => listener(0)))
    stdin.on('end', close)
    return {
      stdin,
      stdout,
      stderr,
      // A dead client answers nothing, even when a command of the room is still running.
      kill: () => {
        dead = true
        closed.forEach((listener) => listener(null))
        return true
      },
      on: (event: string, listener: never) => {
        if (event === 'close') closed.push(listener)
      },
    }
  }
