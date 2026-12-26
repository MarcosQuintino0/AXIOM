import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { Center } from '../../src/modules/axiom/center.js'
import type { Command } from '../../src/modules/axiom/command.js'
import { GitHub } from '../../src/modules/axiom/github.js'
import { laboratory } from '../../src/modules/axiom/lab.js'
import { operate } from '../../src/modules/axiom/operations.js'
import { connections } from '../../src/modules/axiom/views/connections.js'
import { permissions } from '../../src/modules/axiom/views/permissions.js'
import { productNew } from '../../src/modules/axiom/views/product-new.js'
import { products } from '../../src/modules/axiom/views/products.js'
import { repos } from '../../src/modules/axiom/views/repos.js'
import { solution } from '../../src/modules/axiom/views/tests-sources.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'

const hostile = '"><img src=x onerror=alert(1)>'

const failedRun = {
  id: 7,
  run_number: 3,
  status: 'completed',
  conclusion: 'failure',
  head_sha: 'a'.repeat(40),
  head_branch: 'main',
  updated_at: '2026-01-01T10:00:00Z',
  run_started_at: '2026-01-01T09:00:00Z',
}
/** Answers like the GitHub CLI: one failed run for every repository. */
const gh: Command = () =>
  Promise.resolve({
    code: 0,
    stdout: Buffer.from(JSON.stringify({ workflow_runs: [failedRun] })),
    stderr: '',
  })

async function fixture(context: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-setup-'))
  const lab = await laboratory()
  const options = { folder, allowAssistant: false, delay: 1, github: new GitHub(gh) }
  const root = new Workspace(lab.profile, { ...options, demo: true })
  await root.sync()
  const center = new Center(root)
  context.after(async () => {
    await center.close()
    lab.close()
    rmSync(folder, { recursive: true, force: true, maxRetries: 3 })
  })
  const props = (space: Workspace, query = '') => ({
    space,
    center,
    key: 'key',
    id: '',
    view: '',
    params: new URLSearchParams(query),
  })
  const send = (space: Workspace, fields: Record<string, string>, back = '') =>
    operate({ center, space, form: new URLSearchParams(fields), back })
  const product = async (name = 'Loja', base = '') => {
    await send(root, { op: 'product-add', name, base })
    const space = center.entries().at(-1)?.space
    assert.ok(space?.product)
    return space
  }
  const connect = (space: Workspace, fields: Record<string, string>) =>
    send(space, { op: 'repo-connect', host: 'github', role: 'tests', folder: '', ...fields })
  const clone = (name: string) => {
    const path = join(folder, name)
    execFileSync('git', ['init', '--quiet', path])
    return path
  }
  return { folder, root, center, props, send, product, connect, clone }
}

const noticeOf = (address: string | undefined) => address?.slice(1) ?? ''

test('products are listed apart with their own counts and address', async (t) => {
  const { root, props, product, connect } = await fixture(t)
  const space = await product()
  const empty = products(props(root))
  assert.match(empty, /href="\/p\/loja\/"/)
  assert.match(empty, /Produto de laboratório · 0 repositórios · 0 chamados abertos/)
  assert.match(empty, /Sem automações/)
  await connect(space, { name: 'acme/api-tests' })
  const html = products(props(space))
  assert.match(html, /1 repositório ·/)
  assert.match(html, /1 automação com falha/)
  assert.match(html, /Dados de exemplo/)
  assert.match(html, /Em uso/)
  assert.match(html, /href="\?view=product-new">[^<]*Cadastrar produto/)
  assert.match(html, /nunca compartilham chamados, pipelines nem histórico/)
  assert.doesNotMatch(html, /tone-pass/)
})

test('product names are escaped and the list works without a center', async (t) => {
  const { root, props, product } = await fixture(t)
  await product('<img src=x>')
  assert.doesNotMatch(products(props(root)), /<img/)
  root.profile.product = hostile
  const alone = products({ ...props(root), center: undefined })
  assert.doesNotMatch(alone, /<img/)
  assert.match(alone, /&lt;img/)
})

test('the new product form keeps what was typed after an error', async (t) => {
  const { root, props, send } = await fixture(t)
  assert.match(productNew({ ...props(root), center: undefined }), /value="product-add"/)
  const back = await send(root, { op: 'product-add', name: hostile, base: 'http://example.com' })
  const html = productNew(props(root, noticeOf(back)))
  assert.doesNotMatch(html, /<img/)
  assert.match(html, /value="&quot;&gt;&lt;img/)
  assert.match(html, /value="http:\/\/example.com"/)
  assert.match(html, /Próximos passos/)
})

test('repositories show their role and the real state of each lock', async (t) => {
  const { props, product, connect, clone } = await fixture(t)
  const space = await product()
  await connect(space, { name: 'acme/api', role: 'product', folder: clone('api') })
  await connect(space, { name: 'acme/web', role: 'product' })
  await connect(space, { name: 'acme/api-tests' })
  space.guards = new Map([['acme/api', { commit: 'blocked', push: 'allowed' }]])
  const html = repos(props(space)).replaceAll('<wbr>', '')
  assert.match(
    html,
    />acme\/api<\/strong>[\s\S]*Código do produto · GitHub[\s\S]*>acme\/api-tests<\/strong>[\s\S]*Testes · GitHub/,
  )
  assert.match(html, /Commit bloqueado[\s\S]*Push permitido/)
  assert.match(html, /Sem pasta local/)
  // The whole row is one link to the detail, and it holds the name.
  assert.match(
    html,
    /<a class="v2-entry" href="\?view=permissions&amp;name=acme%2Fapi">(?:(?!<\/a>)[\s\S])*<strong>acme\/api<\/strong>/,
  )
  // Each row is read alone, so the facts of a neighbor never stand in for its own.
  const rows = html.match(/<a class="v2-entry" [\s\S]*?<\/a>/g) ?? []
  const row = (name: string) => {
    const found = rows.filter((entry) => entry.includes(`<strong>${name}</strong>`))
    assert.equal(found.length, 1, name)
    return found[0] ?? ''
  }
  const code = row('acme/api')
  assert.match(code, /Código do produto · GitHub/)
  assert.match(code, /Commit bloqueado[\s\S]*Push permitido/)
  assert.doesNotMatch(code, /Testes · |Sem pasta local/)
  const suite = row('acme/api-tests')
  assert.match(suite, /href="\?view=permissions&amp;name=acme%2Fapi-tests"/)
  assert.match(suite, /Testes · GitHub/)
  assert.match(suite, /Sem pasta local/)
  assert.doesNotMatch(suite, /Código do produto|(?:Commit|Push) (?:bloqueado|permitido)/)
  space.guards = new Map([['acme/api', hostile]])
  const unread = repos(props(space))
  assert.match(unread, /Trava sem leitura/)
  assert.doesNotMatch(unread, /<img|(?:Commit|Push) bloqueado/)
})

test('the repository form fills for editing and refills after an error', async (t) => {
  const { folder, props, product, connect } = await fixture(t)
  const space = await product()
  const none = repos(props(space))
  assert.match(none, /Nenhum repositório neste produto/)
  assert.match(none, /href="\?view=repo-new"/)
  const path = join(folder, '<img>')
  await connect(space, { name: 'acme/api', folder: path })
  const editing = repos(props(space, 'edit=acme%2Fapi'))
  assert.match(editing, /Alterar acme\/api/)
  assert.match(editing, /type="hidden" name="name" value="acme\/api"/)
  assert.match(editing, /type="hidden" name="host" value="github"/)
  assert.match(editing, /value="tests" checked/)
  assert.doesNotMatch(editing, /<img>/)
  const back = await connect(space, { name: hostile, host: 'gitlab', folder: 'relative' })
  const failed = repos(props(space, noticeOf(back)))
  assert.doesNotMatch(failed, /<img/)
  assert.match(failed, /value="&quot;&gt;&lt;img/)
  assert.match(failed, /value="gitlab" checked/)
  assert.match(failed, /value="relative"/)
})

test('products that cannot be changed keep the read-only table', async (t) => {
  const { root, props } = await fixture(t)
  const html = repos(props(root))
  assert.match(
    html.replaceAll('<wbr>', ''),
    /href="\?view=permissions&amp;name=demo%2Fapi">(?:(?!<\/a>)[\s\S])*<strong>demo\/api<\/strong>/,
  )
  const detail = permissions(props(root, 'name=demo%2Fapi'))
  assert.match(detail, /Sem clone[\s\S]*não há trava para ler/)
  // Reading again is an action of the top line, so nothing here sends a form.
  assert.doesNotMatch(html + detail, /<form/)
  assert.doesNotMatch(html + detail, /repo-connect|repo-disconnect|value="guard"|view=repo-new/)
})

test('permissions apply the lock in the clone and show what Git says', async (t) => {
  const { center, props, send, product, connect, clone } = await fixture(t)
  const space = await product()
  await connect(space, { name: 'acme/api', folder: clone('api') })
  await space.readGuards(center.gate)
  const open = permissions(props(space, 'name=acme%2Fapi'))
  assert.match(open, /name="commit" value="allowed" checked/)
  assert.match(open, /name="push" value="allowed" checked/)
  assert.match(open, /type="hidden" name="name" value="acme\/api"/)
  assert.match(open, /não tem ferramentas para editar/)
  assert.match(open, /hooks do repositório, como o husky, continuam rodando/)
  assert.match(open, /mesmo com --no-verify/)
  assert.match(open, /não apaga nada[\s\S]*A trava continua na pasta/)
  await send(space, { op: 'guard', name: 'acme/api', commit: 'blocked', push: 'blocked' })
  await space.readGuards(center.gate)
  const locked = permissions(props(space, 'name=acme%2Fapi'))
  assert.match(locked, /name="commit" value="blocked" checked/)
  assert.match(locked, /name="push" value="blocked" checked/)
})

test('permissions offer no lock form without a folder or a reading', async (t) => {
  const { folder, center, props, product, connect } = await fixture(t)
  const space = await product()
  await connect(space, { name: 'acme/web' })
  await connect(space, { name: 'acme/api', folder: join(folder, 'absent') })
  await space.readGuards(center.gate)
  const without = permissions(props(space, 'name=acme%2Fweb'))
  assert.match(without, /Sem pasta local[\s\S]*Informar a pasta/)
  assert.doesNotMatch(without, /value="guard"/)
  assert.match(without, /value="repo-disconnect"/)
  const broken = permissions(props(space, 'name=acme%2Fapi'))
  assert.match(broken, /Não foi possível ler a trava/)
  assert.doesNotMatch(broken, /value="guard"/)
  space.guards = new Map([['acme/api', hostile]])
  assert.doesNotMatch(permissions(props(space, 'name=acme%2Fapi')), /<img/)
})

test('permissions of an unknown repository change nothing', async (t) => {
  const { root, props, product } = await fixture(t)
  const query = 'name=' + encodeURIComponent(hostile)
  for (const space of [root, await product()]) {
    const html = permissions(props(space, query))
    assert.match(html, /Repositório não encontrado/)
    assert.doesNotMatch(html, /<img|<form/)
  }
})

test('connections of a registered product show only what it uses', async (t) => {
  const { props, product, connect } = await fixture(t)
  const space = await product()
  const empty = connections(props(space))
  assert.match(empty, /Desligado[\s\S]*Não informado[\s\S]*Sem endereço/)
  assert.doesNotMatch(empty, /<h2>GitHub<|<h2>GitLab<|>Conectado</)
  await connect(space, { name: 'acme/api', role: 'product' })
  await connect(space, { name: 'acme/api-tests' })
  const github = connections(props(space))
  assert.match(github, /<h2>GitHub<\/h2>[\s\S]*não vê nem guarda o token/)
  assert.match(github, /1 de 1/)
  assert.match(github, /Repositórios de código/)
  assert.doesNotMatch(github, /<h2>GitLab</)
  await connect(space, { name: 'group/tests', host: 'gitlab' })
  assert.match(connections(props(space)), /<h2>GitLab</)
  assert.match(connections(props(space)), /<h2>Assistentes de IA</)
})

test('each kind of gap has its own next step', () => {
  const gap = (reason: string) => solution(`GitHub, acme/api: ${reason}.`)
  assert.match(gap('o GitHub CLI não está conectado'), /gh auth login/)
  assert.match(gap('o GitHub CLI (gh) não respondeu ou não está instalado'), /Instale o GitHub/)
  assert.match(gap('repositório não encontrado ou sem acesso (HTTP 404)'), /nome do repositório/)
  assert.match(gap('acesso recusado pelo GitHub'), /gh auth status/)
  assert.match(gap('nenhum pipeline retornado'), /Rode um pipeline/)
  assert.match(solution('GitLab: GITLAB_TOKEN ausente ou inválido.'), /variável de ambiente/)
  assert.match(solution('GitLab, projeto a/b: acesso recusado (HTTP 403).'), /acesso do token/)
  assert.match(solution('Zoho: limite de 20 excedido; 1 item(ns).'), /Reduza a lista/)
  assert.match(solution('GitLab, projeto a/b: tempo limite excedido.'), /Confira a rede/)
  assert.doesNotMatch(solution('GitLab, projeto a/b: resposta em formato inválido.'), /perfil/)
  assert.match(solution('GitLab: o projeto na posição 1 é inválido; use grupo/projeto.'), /perfil/)
})
