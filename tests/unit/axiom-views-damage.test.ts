import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'

import { laboratory } from '../../src/modules/axiom/lab.js'
import { render } from '../../src/modules/axiom/view.js'
import { solution } from '../../src/modules/axiom/views/tests-sources.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'

async function fixture(context: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-damage-'))
  const lab = await laboratory()
  const options = { folder, demo: true, allowAssistant: false, delay: 1 }
  const space = new Workspace(lab.profile, options)
  await space.sync()
  context.after(async () => {
    await space.close()
    lab.close()
    rmSync(folder, { recursive: true, force: true })
  })
  const page = (query: string) => {
    const html = render(space, new URLSearchParams(query), 'key')
    return html.slice(html.indexOf('<main'), html.indexOf('</main>'))
  }
  const run = async (item: string) => {
    const id = space.launch(item, 'local')
    assert.ok(id)
    while (space.active) await new Promise((resolve) => setTimeout(resolve, 5))
    return id
  }
  const alter = (id: string, position: number, change: (body: string) => string) => {
    const database = new DatabaseSync(join(folder, 'axiom.db'))
    const where = 'WHERE run=? AND position=?'
    const row = database.prepare(`SELECT body FROM steps ${where}`).get(id, position)
    const body = change(String(row?.body))
    assert.notEqual(body, row?.body)
    database.prepare(`UPDATE steps SET body=? ${where}`).run(body, id, position)
    database.close()
  }
  return { lab, space, page, run, alter }
}

test('one damaged record does not hide the other attempts and verdicts', async (context) => {
  const { page, run, alter } = await fixture(context)
  const damaged = await run('1842')
  await run('1843')
  alter(damaged, 0, () => '[old] text')
  assert.match(
    page('view=investigations'),
    /Registro danificado[\s\S]*8 de 8|8 de 8[\s\S]*Registro danificado/,
  )
  const done = page('view=reports&show=done')
  assert.match(done, /Sem leitura<\/span>[\s\S]*Registro danificado/)
  assert.match(done, /O registro está danificado e não pode ser lido/)
  assert.ok(done.includes('view=flow&amp;id=' + damaged))
  assert.match(
    done,
    /Consulta do valor líquido[\s\S]*8 de 8|8 de 8[\s\S]*Consulta do valor líquido/,
  )
  assert.match(page('view=home'), /Chamado 1842\. O registro está danificado/)
  assert.match(page('view=flow&id=' + damaged), /O registro está danificado[\s\S]*Voltar/)
})

test('an approved record never claims readings that its checks contradict', async (context) => {
  const { page, run, alter } = await fixture(context)
  const id = await run('1843')
  assert.match(page('view=reports'), /com o valor esperado nas duas leituras/)
  alter(id, 4, (body) => body.replace('Observado: 160', 'Observado: 140'))
  for (const view of ['view=reports', 'view=flow&id=' + id]) {
    assert.doesNotMatch(page(view), /com o valor esperado nas duas leituras/)
    assert.match(page(view), /as verificações não confirmam isso|não permite resumir/)
  }
})

test('the lab stops being reported as responding after a run without an answer', async (context) => {
  const { lab, page, run } = await fixture(context)
  await run('1843')
  await run('1844')
  assert.match(page('view=connections'), />Respondendo</)
  lab.close()
  await run('1843')
  assert.doesNotMatch(page('view=connections'), />Respondendo</)
  assert.match(page('view=connections'), /Sem resultado conclusivo/)
})

test('an address outside the allowed scope is not reported as ready', async (context) => {
  const { space, page } = await fixture(context)
  assert.match(page('view=agents'), />Pronto</)
  space.profile.base = 'https://example.com'
  assert.doesNotMatch(page('view=agents'), />Pronto</)
  assert.match(page('view=agents'), /Endereço inválido/)
})

test('a malformed answer of the service is not blamed on the local profile', () => {
  assert.doesNotMatch(solution('GitLab, projeto a/b: resposta em formato inválido.'), /perfil/)
  assert.match(solution('GitLab: o projeto na posição 1 é inválido; use grupo/projeto.'), /perfil/)
})

test('pending items of an inconclusive verdict are not left folded', async (context) => {
  const { lab, page, run } = await fixture(context)
  assert.match(page('view=flow&id=' + (await run('1842'))), /<details><summary>/)
  lab.close()
  const unanswered = page('view=flow&id=' + (await run('1843')))
  assert.match(unanswered, /sem resultado confiável[\s\S]*<details open>/)
})
