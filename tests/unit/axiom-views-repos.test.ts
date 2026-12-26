import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { Center } from '../../src/modules/axiom/center.js'
import type { Command } from '../../src/modules/axiom/command.js'
import { GitHub } from '../../src/modules/axiom/github.js'
import { laboratory } from '../../src/modules/axiom/lab.js'
import {
  agentRules,
  copyEditingAllowed,
  isolationConditions,
  provenByPanel,
} from '../../src/modules/axiom/policy.js'
import type { Repository } from '../../src/modules/axiom/products.js'
import { isolation } from '../../src/modules/axiom/views/isolation.js'
import { permissions } from '../../src/modules/axiom/views/permissions.js'
import { repoNew } from '../../src/modules/axiom/views/repo-new.js'
import { repos } from '../../src/modules/axiom/views/repos.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'

const hostile = '"><img src=x onerror=alert(1)>'
const gh: Command = () =>
  Promise.resolve({ code: 0, stdout: Buffer.from('{"workflow_runs":[]}'), stderr: '' })

async function fixture(context: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-repos-'))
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
  center.add({ name: 'Loja', base: '' })
  const space = center.entries().at(-1)?.space
  assert.ok(space?.product)
  const product = space.product
  /** Sets the list directly: the screens only read it. */
  const withRepositories = (...items: Partial<Repository>[]) => {
    space.product = {
      ...product,
      repositories: items.map((item) => ({
        name: 'acme/api',
        host: 'github',
        role: 'product',
        folder: '',
        ...item,
      })),
    }
  }
  return { folder, root, space, props, withRepositories }
}

test('copy editing is denied until every condition is proven', () => {
  assert.equal(provenByPanel.size, 0)
  assert.equal(copyEditingAllowed(provenByPanel), false)
  assert.equal(copyEditingAllowed(new Set(isolationConditions.slice(1))), false)
  assert.equal(copyEditingAllowed(new Set(isolationConditions)), true)
  assert.equal(agentRules('product', provenByPanel)[1]?.edit, 'until-isolated')
  assert.equal(agentRules('product', new Set(isolationConditions))[1]?.edit, 'performance-only')
  for (const role of ['product', 'tests'] as const) {
    const rules = agentRules(role, new Set(isolationConditions))
    assert.equal(rules[0]?.edit, 'forbidden')
    for (const { commit, push } of rules)
      assert.deepEqual([commit, push], ['forbidden', 'forbidden'])
  }
})

test('the rules for agents do not change with the lock read from Git', async (t) => {
  const { folder, space, props, withRepositories } = await fixture(t)
  withRepositories({ folder: join(folder, 'clone') })
  space.guards = new Map([['acme/api', { commit: 'allowed', push: 'blocked' }]])
  const list = repos(props(space))
  assert.match(list, /Commit permitido[\s\S]*Push bloqueado[\s\S]*Somente leitura/)
  assert.match(list, /Commit e push são proibidos mesmo com o Git liberado/)
  const detail = permissions(props(space, 'name=acme%2Fapi'))
  assert.match(detail, /Regras para os agentes[\s\S]*Cópia temporária de performance/)
  assert.match(detail, /Negada até comprovar o isolamento/)
  assert.match(detail, /não uma trava técnica/)
  assert.match(detail, /view=isolation&amp;name=acme%2Fapi/)
  assert.match(detail, /Trava no Git deste clone[\s\S]*name="commit" value="allowed" checked/)
})

test('a lock that was not read is never shown as blocked', async (t) => {
  const { folder, space, props, withRepositories } = await fixture(t)
  withRepositories({ folder: join(folder, 'clone') })
  const unread: [string, string][][] = [[], [['acme/api', hostile]]]
  for (const entries of unread) {
    space.guards = new Map(entries)
    const list = repos(props(space))
    assert.match(list, /Trava sem leitura/)
    assert.doesNotMatch(list, /(?:Commit|Push) (?:bloqueado|permitido)|<img/)
  }
})

test('adding has its own screen and older addresses still reach it', async (t) => {
  const { space, props, withRepositories } = await fixture(t)
  assert.match(repos(props(space)), /href="\?view=repo-new">/)
  const adding = repoNew(props(space))
  assert.match(adding, /Dados do repositório[\s\S]*Proteções do produto/)
  assert.match(adding, /value="repo-connect"/)
  assert.match(adding, /name="csrf" value="key"/)
  assert.match(adding, /href="\?view=repos">Cancelar/)
  withRepositories({})
  assert.doesNotMatch(repos(props(space)), /repo-connect/)
  assert.match(repos(props(space, 'edit=acme%2Fapi')), /Salvar repositório/)
  assert.doesNotMatch(repos(props(space, 'edit=acme%2Fother')), /repo-connect/)
})

test('a product that is only read offers no form on any repository screen', async (t) => {
  const { root, props } = await fixture(t)
  const html = [
    repoNew(props(root)),
    permissions(props(root, 'name=demo%2Fweb')),
    isolation(props(root)),
    isolation(props(root, 'name=demo%2Fweb')),
    repos(props(root, 'edit=demo%2Fweb')).replace(/<form[\s\S]*?<\/form>/, ''),
  ].join('')
  assert.doesNotMatch(html, /<form|repo-connect/)
})

test('isolation shows nothing as proven and offers no way to run', async (t) => {
  const { space, root, props, withRepositories } = await fixture(t)
  withRepositories({})
  for (const html of [
    isolation(props(space)),
    isolation(props(space, 'name=acme%2Fapi')),
    isolation(props(root)),
  ]) {
    assert.match(html, /O laboratório não pode iniciar/)
    assert.match(html, /0 de 4 comprovadas/)
    assert.equal(html.match(/>Não comprovada</g)?.length, 4)
    assert.doesNotMatch(html, /Verificada|<form|<button/)
  }
  assert.match(isolation(props(space, 'name=acme%2Fapi')), /Voltar às permissões/)
})

test('a tests repository has no performance copy', async (t) => {
  const { space, props, withRepositories } = await fixture(t)
  withRepositories({ name: 'acme/api-tests', role: 'tests' })
  const detail = permissions(props(space, 'name=acme%2Fapi-tests'))
  assert.match(detail, /Área de QA separada[\s\S]*Só automação/)
  assert.doesNotMatch(detail, /Cópia temporária|view=isolation/)
  for (const name of ['acme%2Fapi-tests', 'acme%2Fnone', ''])
    assert.match(isolation(props(space, 'name=' + name)), /Isolamento não se aplica/)
})

test('hostile names stay as text on every repository screen', async (t) => {
  const { space, props, withRepositories } = await fixture(t)
  withRepositories({ name: hostile, folder: hostile })
  space.guards = new Map([[hostile, hostile]])
  const query = 'name=' + encodeURIComponent(hostile)
  const edit = 'edit=' + encodeURIComponent(hostile)
  const html = [
    repos(props(space)),
    permissions(props(space, query)),
    isolation(props(space, query)),
    repoNew(props(space, edit)),
  ].join('')
  assert.doesNotMatch(html, /<img/)
  assert.match(html, /&lt;img/)
})
