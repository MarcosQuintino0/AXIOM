import assert from 'node:assert/strict'
import { test } from 'node:test'

import { markerOf } from '../../src/modules/axiom/coverage/model.js'
import { coveragePanel, startFields } from '../support/coverage-panel.js'
import { contract, manual } from '../support/coverage-product.js'

const caseNamed = (
  map: Awaited<ReturnType<typeof coveragePanel>>['map'],
  title: string,
  state = 'defined',
) => {
  const item = map
    .need()
    .cases.find((entry) => entry.title.includes(title) && entry.state === state)
  assert.ok(item, title)
  return item
}
const areaNamed = (map: Awaited<ReturnType<typeof coveragePanel>>['map'], name: string) => {
  const area = map.need().areas.find((entry) => entry.name === name)
  assert.ok(area, name)
  return area
}

test('a product without tests is mapped from the panel and nothing is invented', async (t) => {
  const { get, post, map } = await coveragePanel(t)
  assert.match(await get('view=home'), /Este produto ainda não tem um mapa/)
  assert.match(
    await get('view=coverage-changes'),
    /Mapear um produto/,
    'the first step comes first',
  )
  const setup = await get('view=coverage-setup')
  assert.match(setup, /name="version"[^>]*value="2\.4\.0"/)

  const { html, query } = await post(startFields(), 'view=coverage-setup')
  assert.equal(query.get('view'), 'coverage')
  assert.match(html, /Mapa da versão 2\.4\.0 pronto/)
  assert.match(html, /Frontend · 3 telas em/)
  assert.match(html, /Produto mapeado<\/span><b>0%/)
  assert.match(html, /Nenhuma mudança detectada/)
  const backend = await get('view=coverage&layer=api')
  assert.match(backend, /Backend · 2 operações em/)
  assert.match(backend, /Clientes/)

  const home = await get('view=home')
  assert.match(home, /Automação do frontend/)
  assert.match(home, /Automação do backend/)
  assert.match(home, /aria-label="Automações, /, 'the pipelines stay on the same page')
  assert.doesNotMatch(home, /v2-cov-bell"/, 'no alert without a change')
  assert.equal(
    (home.match(/<nav aria-label="Principal">[^]*?<\/nav>/)?.[0].match(/<a /g) ?? []).length,
    5,
  )
  assert.equal(map.need().tests.length, 0)
})

test('search, filters and modules find screens and cases', async (t) => {
  const { get, post, map } = await coveragePanel(t)
  await post(startFields(), 'view=coverage-setup')
  const orders = areaNamed(map, 'Pedidos')
  const found = await get('view=coverage&layer=telas&q=DESCONTO')
  assert.match(found, new RegExp(`id=${orders.id}`))
  assert.doesNotMatch(found, new RegExp(`id=${areaNamed(map, 'Estoque').id}`))
  assert.match(await get('view=coverage&q=nada-assim'), /Nenhum resultado para esta busca/)
  const tested = await get(`view=coverage&module=${encodeURIComponent(orders.module)}&show=tested`)
  assert.match(tested, /Nenhum resultado para esta busca/)
  assert.match(
    await get('view=coverage&q=%22%3E%3Cimg%20src%3Dx%3E'),
    /&quot;&gt;&lt;img src=x&gt;/,
  )
})

test('cases are chosen, postponed and requested, and the product stays untouched', async (t) => {
  const { get, post, map, url } = await coveragePanel(t)
  await post(startFields(), 'view=coverage-setup')
  const limit = caseNamed(map, 'no máximo')
  const area = `view=coverage-area&id=${limit.area}`

  const picked = await post({ op: 'coverage-pick', id: limit.id, on: '1' }, area)
  assert.equal(picked.query.get('view'), 'coverage-area', 'the person stays on the page')
  assert.match(picked.html, /1 caso selecionado/)
  const later = await post({ op: 'coverage-later', id: limit.id }, area)
  assert.doesNotMatch(later.html, /1 caso selecionado/)
  assert.match(later.html, /Para depois/)
  await post({ op: 'coverage-add', id: limit.id }, area)

  const question = caseNamed(map, 'Qual é a regra', 'question')
  const refused = await post({ op: 'coverage-pick', id: question.id, on: '1' }, area)
  assert.match(refused.html, /não pode ser selecionado/)
  const page = await get(`view=coverage-case&id=${question.id}`)
  assert.match(page, /Automação pendente/)
  assert.doesNotMatch(page, /Selecionar para automação/)

  const asked = await post({ op: 'coverage-request', id: '' }, 'view=coverage-selection')
  assert.match(asked.html, /Pedido criado/)
  const [request] = map.need().requests
  assert.ok(request)
  const file = await fetch(`${url}?view=coverage-request&id=${request.id}&version=2.4.0`)
  assert.match(
    file.headers.get('content-disposition') ?? '',
    /^attachment; filename="AXIOM-pedido-/,
  )
  assert.ok((await file.text()).includes(markerOf(limit.id)))
  assert.deepEqual(map.need().plan, [])
  assert.match(
    await get('view=coverage'),
    /Produto mapeado<\/span><b>0%/,
    'a request is not a test',
  )
  const empty = await post({ op: 'coverage-request', id: '' }, 'view=coverage-selection')
  assert.match(empty.html, /Selecione pelo menos um caso/)
})

test('a failed test counts, and the case compares what was expected and received', async (t) => {
  const { get, post, map, box } = await coveragePanel(t)
  await post(startFields(), 'view=coverage-setup')
  const limit = caseNamed(map, 'no máximo')
  const mark = markerOf(limit.id)
  box.write('qa', 'specs/a.spec.ts', `test('${mark} limite', () => { expect(1).toBe(1) })`)
  box.write(
    'qa',
    'junit.xml',
    `<testsuites><testsuite><testcase classname="specs/a.spec.ts" name="${mark} limite"><failure message="total ficou em R$ 60,00 &lt;b&gt;"/></testcase></testsuite></testsuites>`,
  )
  const changed = await get('view=coverage')
  assert.match(changed, /O mapa ainda mostra a leitura anterior/)
  assert.match(changed, /Produto mapeado<\/span><b>0%/)
  await post({ op: 'coverage-refresh', id: '' })
  const page = await get(`view=coverage-case&id=${limit.id}`)
  assert.match(page, /Falhou/)
  assert.match(page, /total ficou em R\$ 60,00 &lt;b&gt;/)
  assert.doesNotMatch(page, /Selecionar para automação/)
  assert.match(
    await get(`view=coverage-area&id=${limit.area}`),
    /<b>1<\/b>|1 de \d+ casos? com automação/,
  )
  const math = await get('view=coverage-math')
  assert.match(math, /Automação por módulo/)
  assert.match(math, /Um teste que falhou continua automatizado/)
})

test('a changed rule alerts, waits for the person and keeps its history', async (t) => {
  const { get, post, box, map } = await coveragePanel(t)
  await post(startFields(), 'view=coverage-setup')
  const limit = caseNamed(map, 'no máximo')
  box.write('web', 'docs/manual.md', manual.replace('R$ 50,00', 'R$ 80,00'))
  const home = await get('view=home')
  assert.match(home, /v2-cov-bell"[^>]*aria-label="Mapa de cobertura: 1 mudança"/)
  assert.equal(map.update.running, false, 'opening the page never starts an agent')

  const silent = await post({ op: 'coverage-watch', id: '' }, 'view=coverage-watch')
  assert.match(silent.html, /Avisos salvos/)
  assert.doesNotMatch(await get('view=home'), /v2-cov-bell"/)
  assert.match(await get('view=coverage'), /O mapa ainda mostra/, 'the map itself always says it')

  const updated = await post({ op: 'coverage-refresh', id: '' }, 'view=coverage-changes')
  assert.match(updated.html, /Regra vigente/)
  assert.match(updated.html, /R\$ 80,00/)
  assert.match(map.caseOf(limit.id)?.expected ?? '', /50,00/)
  assert.match(await get(`view=coverage-case&id=${limit.id}`), /Regra em revisão/)

  const [pending] = map.pending
  assert.ok(pending)
  const kept = await post(
    { op: 'coverage-decide', id: pending.id, accepted: '' },
    'view=coverage-changes',
  )
  assert.match(kept.html, /Regra vigente mantida/)
  assert.equal(map.pending.length, 0)
  const twice = await post(
    { op: 'coverage-decide', id: pending.id, accepted: '1' },
    'view=coverage-changes',
  )
  assert.match(twice.html, /não está mais no mapa/, 'an old page cannot decide again')
})

test('the agent works on a real click, is followed and fails without losing the map', async (t) => {
  let release: () => void = () => undefined
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  let calls = 0
  const claude = async () => {
    calls++
    await gate
    return { answer: { nonsense: true }, model: 'fake', tokens: 0 } as never
  }
  const { get, post, map, box } = await coveragePanel(t, { allowed: true, agents: { claude } })
  await post(startFields(), 'view=coverage-setup')
  await get('view=home')
  await get('view=coverage')
  assert.equal(calls, 0)
  box.write('web', 'docs/manual.md', `${manual}\n\nNova frase.\n`)
  const before = map.need().cases.length
  const started = await post({ op: 'coverage-update', id: 'claude' })
  assert.match(started.html, /Atualizando mapa…/)
  assert.match(started.html, /data-live="true"/)
  const second = await post({ op: 'coverage-update', id: 'claude' })
  assert.match(second.html, /já está sendo atualizado/)
  release()
  for (let turn = 0; map.update.running && turn < 200; turn++)
    await new Promise((done) => setTimeout(done, 10))
  const ended = await get('view=coverage-changes')
  assert.equal(calls, 1)
  assert.match(ended, /A última atualização não terminou/)
  assert.equal(map.need().cases.length, before)
})

test('without permission the panel offers only the calculated update', async (t) => {
  const { get, post } = await coveragePanel(t)
  await post(startFields(), 'view=coverage-setup')
  assert.doesNotMatch(await get('view=coverage-changes'), /Atualizar mapa com IA<\/button>/)
  const refused = await post({ op: 'coverage-update', id: 'claude' })
  assert.match(refused.html, /A IA está desligada/)
})

test('a rule confirmed by the person becomes a case with its origin', async (t) => {
  const { post, get, map } = await coveragePanel(t)
  await post(startFields(), 'view=coverage-setup')
  const question = caseNamed(map, 'Qual é a regra', 'question')
  const from = `view=coverage-case&id=${question.id}`
  assert.match((await post({ op: 'coverage-ask', id: question.id }, from)).html, /Dúvida guardada/)
  const short = await post(
    { op: 'coverage-confirm', id: question.id, expected: 'Abre', source: '' },
    from,
  )
  assert.match(short.html, /Escreva o resultado esperado/)
  const done = await post(
    ...([
      {
        ...{ op: 'coverage-confirm', id: question.id },
        ...{ expected: 'A tela mostra <b>3</b> pedidos', source: 'Reunião de produto' },
      },
      from,
    ] as const),
  )
  assert.match(done.html, /Regra confirmada por você/)
  assert.match(done.html, /A tela mostra &lt;b&gt;3&lt;\/b&gt; pedidos/)
  assert.match(done.html, /Selecionar para automação/)
  assert.match(await get('view=coverage-library&q=reuniao'), /Reunião de produto/)
})

test('contract, sources and missing items have their own pages', async (t) => {
  const { post, get, map } = await coveragePanel(t)
  await post(startFields(), 'view=coverage-setup')
  const operation = areaNamed(map, 'Alterar pedido')
  const page = await get(`view=coverage-area&id=${operation.id}`)
  assert.match(page, /Casos derivados do contrato/)
  assert.match(page, /Recusar · 422/)
  assert.match(await get(`view=coverage-contract&id=${operation.id}`), /Regras lidas do contrato/)
  const limit = caseNamed(map, 'no máximo')
  assert.match(await get(`view=coverage-rule&id=${limit.rule}`), /Trecho do arquivo/)
  assert.match(
    await get(`view=coverage-review&layer=api&module=${operation.module}`),
    /Revisar sugestões/,
  )
  for (const view of ['area', 'case', 'rule', 'contract', 'review'])
    assert.match(await get(`view=coverage-${view}&id=none&module=none`), /Item não encontrado/)
})

test('pictures and requests answer only for what is in the map', async (t) => {
  const { url, post, map } = await coveragePanel(t)
  await post(startFields(), 'view=coverage-setup')
  for (const query of [
    'view=coverage-photo&version=2.4.0&id=../axiom.db',
    'view=coverage-photo&version=2.4.0&id=',
    'view=coverage-request&version=2.4.0&id=none',
  ])
    assert.equal((await fetch(`${url}?${query}`)).status, 404, query)
  const refused = await fetch(url, {
    ...{ method: 'POST', headers: { origin: new URL(url).origin } },
    body: new URLSearchParams({ csrf: 'wrong', op: 'coverage-clear', id: '' }),
  })
  assert.equal(refused.status, 403)
  const photo = await post({ op: 'coverage-photo', id: areaNamed(map, 'Pedidos').id })
  assert.match(photo.html, /Cadastre o endereço local/)
})

test('each version keeps its own map, and a broken contract is announced', async (t) => {
  const { post, get, map, box } = await coveragePanel(t)
  await post(startFields(), 'view=coverage-setup')
  const limit = caseNamed(map, 'no máximo')
  await post({ op: 'coverage-add', id: limit.id })
  box.write('web', 'package.json', JSON.stringify({ name: 'loja', version: '2.5.0' }))
  const alert = await get('view=coverage')
  assert.match(alert, /O mapa ainda mostra a leitura anterior|informa a versão 2\.5\.0/)
  await post(startFields('2.5.0'), 'view=coverage-setup')
  assert.deepEqual(map.need().plan, [])
  const back = await post({ op: 'coverage-open', id: '2.4.0' }, 'view=coverage-setup')
  assert.match(back.html, /Versão 2\.4\.0/)
  assert.deepEqual(map.need().plan, [limit.id])

  box.write('web', 'docs/openapi.json', JSON.stringify(contract).slice(0, 200))
  await post({ op: 'coverage-refresh', id: '' })
  assert.match(await get('view=coverage'), /avisos? sobre a leitura das fontes/)
})
