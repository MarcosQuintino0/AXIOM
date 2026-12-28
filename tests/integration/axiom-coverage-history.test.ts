import assert from 'node:assert/strict'
import { test } from 'node:test'

import { briefOf } from '../../src/modules/axiom/coverage/brief.js'
import { coveragePanel, startFields } from '../support/coverage-panel.js'
import { manual } from '../support/coverage-product.js'

test('a contract-only map opens on the API without hiding an explicit request for the frontend', async (t) => {
  const { post, get } = await coveragePanel(t)
  await post(
    { op: 'coverage-start', id: '', version: '1', picked: 'contract' },
    'view=coverage-setup',
  )
  const main = await get('view=coverage')
  assert.match(main, /Alterar pedido|Listar clientes/)
  assert.doesNotMatch(main, /Essa fonte não foi selecionada/)
  assert.match(await get('view=coverage&layer=telas'), /Essa fonte não foi selecionada/)
})

test('a changed proposal list cannot be approved from an old form and a request keeps its original text', async (t) => {
  const { map, box, get, post } = await coveragePanel(t)
  await post(startFields(), 'view=coverage-setup')
  const limit = map.need().cases.find((item) => item.expected.includes('50,00'))
  assert.ok(limit)
  await post({ op: 'coverage-add', id: limit.id })
  await post({ op: 'coverage-request', id: '' }, 'view=coverage-selection')
  assert.match(await get('view=coverage'), /Ver pedidos de automação/)
  const original = map.need().requests[0]?.text
  assert.ok(original?.includes('50,00'))
  box.write('web', 'package.json', JSON.stringify({ name: 'loja', version: '2.5.0' }))
  box.write(
    'web',
    'docs/manual.md',
    manual.replace('50,00', '80,00').replace('mantém o desconto', 'remove o desconto'),
  )
  for (const path of ['view=coverage', 'view=coverage-changes'])
    assert.match(await get(path), /informa a versão 2\.5\.0/)
  await map.refresh()
  const shown = await get('view=coverage-changes')
  const batch = /name="batch" value="([^"]+)"/.exec(shown)?.[1]
  assert.ok(batch)
  const pending = map.pending.length
  assert.ok(pending >= 2)
  const fields = { op: 'coverage-decide', id: 'all', accepted: '1' }
  const old = await post({ ...fields, batch: 'stale' }, 'view=coverage-changes')
  assert.match(old.html, /propostas mudaram/)
  assert.equal(map.pending.length, pending)
  await post({ ...fields, batch }, 'view=coverage-changes')
  assert.equal(map.pending.length, 0)
  assert.match(map.caseOf(limit.id)?.expected ?? '', /80,00/)
  const request = map.need().requests[0]
  assert.ok(request)
  assert.equal(briefOf(map.productName, map.need(), request), original)
  box.remove('web', 'docs/manual.md')
  await map.refresh()
  for (const item of map.pending)
    await post({ op: 'coverage-decide', id: item.id, accepted: '1' }, 'view=coverage-changes')
  assert.deepEqual(map.need().requests[0]?.cases, [limit.id])
  assert.match(await get('view=coverage-selection'), /caso não está mais no mapa/)
})
