import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { InventorySource } from '../../src/modules/product-map/inventory/index.js'
import { discoverInventory } from '../../src/modules/product-map/inventory/index.js'

test('OpenAPI operations preserve JSON pointers and flag unresolved paths without following references', () => {
  const content = JSON.stringify({
    openapi: '3.1.0',
    paths: {
      '/unresolved': { $ref: '../external.json' },
      '/orders/{id}': {
        get: { operationId: 'readOrder', responses: { 200: { description: 'ignored' } } },
        patch: { operationId: 'updateOrder' },
        parameters: [],
      },
      'x-other': { get: {} },
    },
  })
  const report = discoverInventory([
    { id: 'contract', kind: 'openapi', content, path: 'spec.json' },
  ])

  assert.deepEqual(report.items, [
    {
      kind: 'api-operation',
      sourceId: 'contract',
      pointer: '/paths/~1orders~1{id}/get',
      method: 'GET',
      path: '/orders/{id}',
      operationId: 'readOrder',
    },
    {
      kind: 'api-operation',
      sourceId: 'contract',
      pointer: '/paths/~1orders~1{id}/patch',
      method: 'PATCH',
      path: '/orders/{id}',
      operationId: 'updateOrder',
    },
  ])
  assert.equal(report.sources[0]?.status, 'partial')
  assert.deepEqual(report.sources[0]?.notes, ['unresolved-path-reference'])
  assert.doesNotMatch(JSON.stringify(report), /external\.json|description/)
})

test('a valid empty paths object differs from invalid JSON and an unrelated JSON object', () => {
  const report = discoverInventory([
    { id: 'empty', kind: 'openapi', content: '{"openapi":"3.0.0","paths":{}}' },
    { id: 'invalid', kind: 'openapi', content: 'private-mission-test-value malformed' },
    { id: 'unrelated', kind: 'openapi', content: '{"paths":{}}' },
  ])

  assert.deepEqual(
    report.sources.map(({ status, itemCount, notes }) => [status, itemCount, notes]),
    [
      ['enumerated', 0, []],
      ['unreadable', 0, ['invalid-json']],
      ['unreadable', 0, ['unsupported-openapi-document']],
    ],
  )
  assert.doesNotMatch(JSON.stringify(report), /private-mission-test-value/)
})

test('frontend and HTML candidates preserve the reported lines and omit nonliteral or external targets', () => {
  const report = discoverInventory([
    {
      id: 'router',
      kind: 'frontend',
      content: [
        "// const ignored = { path: '/comment' }",
        'const label = "{ path: \'/in-a-string\' }"',
        "export const routes = [{ path: '/orders/:id' }, { path: base + '/dynamic' }]",
        "<Route element={<Order/>} path={'order/:id'} />",
        '<Route path={someRoute()} />',
      ].join('\r\n'),
    },
    {
      id: 'page',
      kind: 'html',
      content: [
        '<title>Order review</title>',
        '<!-- <a href="/hidden">Hidden</a> -->',
        '<h1>Review <em>order</em></h1>',
        '<form action=/orders>',
        '<a title=\'href="/wrong"\' href="orders.html">Details</a>',
        '<script>const hidden = \'<a href="/hidden">\';</script>',
        '<a href="https://outside.example/orders">Outside</a>',
        '<a href="/orders?session=ignored">Query</a>',
      ].join('\n'),
    },
  ])

  assert.deepEqual(report.items, [
    { kind: 'screen', line: 1, syntax: 'html-title', title: 'Order review', sourceId: 'page' },
    { kind: 'screen', line: 3, syntax: 'html-heading', title: 'Review order', sourceId: 'page' },
    { kind: 'route', line: 4, syntax: 'html-form', path: '/orders', sourceId: 'page' },
    { kind: 'route', line: 5, syntax: 'html-link', path: 'orders.html', sourceId: 'page' },
    { kind: 'route', line: 3, syntax: 'path-property', path: '/orders/:id', sourceId: 'router' },
    { kind: 'route', line: 4, syntax: 'jsx-route', path: 'order/:id', sourceId: 'router' },
  ])
  assert.ok(report.sources.every(({ status }) => status === 'partial'))
})

test('test declarations and comparison syntax are reported with independent origins', () => {
  const content = [
    '/* test("comment", () => expect(true).toBe(true)) */',
    'test("order after saving", async ({ page, request }) => {',
    '  await page.goto("/orders")',
    '  const response = await request.get("/api/orders")',
    '  expect(response.status()).not.toBe(500)',
    '})',
    'test.skip("disabled order calculation", () => {})',
    'test.todo("order refund")',
    'test.describe("suite metadata", () => {})',
    'test(dynamicTitle, () => {})',
  ].join('\n')
  const report = discoverInventory([{ id: 'automation', kind: 'test', content }])

  assert.deepEqual(
    report.items.map((item) => {
      if (item.kind === 'test') return [item.line, item.title, item.mode]
      assert.equal(item.kind, 'test-signal')
      return [item.line, item.syntax, item.signal]
    }),
    [
      [2, 'order after saving', 'declared'],
      [3, 'page.goto', 'ui-interaction'],
      [4, 'request.get', 'api-request'],
      [5, 'expect.not.toBe', 'assertion'],
      [7, 'disabled order calculation', 'disabled'],
      [8, 'order refund', 'disabled'],
    ],
  )
  assert.equal(report.sources[0]?.status, 'partial')
})

test('document markers preserve explicit acceptance items and ignore fenced examples', () => {
  const report = discoverInventory([
    {
      id: 'criteria',
      kind: 'document',
      content: [
        '# Pedidos',
        '## Critérios de aceite',
        '- [x] O total persistido corresponde ao total confirmado',
        '~~~md',
        '- [ ] Exemplo do manual',
        '~~~',
        '## Referências',
        '- Notas do time',
        'CA-01 A confirmação menciona a moeda',
      ].join('\n'),
    },
    {
      id: 'scenario',
      kind: 'document',
      path: 'checkout.feature',
      content: [
        'Funcionalidade: Pedidos',
        'Cenário: Atualizar a quantia',
        'Então o total permanece',
      ].join('\n'),
    },
  ])

  assert.deepEqual(
    report.items.map((item) => {
      assert.equal(item.kind, 'document-item')
      return [item.sourceId, item.line, item.category]
    }),
    [
      ['criteria', 1, 'heading'],
      ['criteria', 2, 'heading'],
      ['criteria', 3, 'acceptance'],
      ['criteria', 7, 'heading'],
      ['criteria', 9, 'acceptance'],
      ['scenario', 1, 'scenario'],
      ['scenario', 2, 'scenario'],
      ['scenario', 3, 'step'],
    ],
  )
})

test('documented method and path pairs remain candidates with Markdown line references', () => {
  const content = [
    '| Command | Outcome |',
    '| --- | --- |',
    '| `POST /api/emprestar` | Loan created |',
    '| `GET` | `/api/loans/{id}` |',
    '| `DELETE /api/loans?token=sample-data` |',
    '| `GET https://external.example/orders` |',
    '| `GET //external.example/orders` |',
    '| `OPEN /unknown` |',
    '~~~',
    'PATCH /fenced-example',
    '~~~',
  ].join('\n')
  const report = discoverInventory([{ id: 'methods', kind: 'document', content }])

  assert.deepEqual(report.items, [
    {
      kind: 'api-operation',
      sourceId: 'methods',
      method: 'POST',
      path: '/api/emprestar',
      line: 3,
      syntax: 'document-route',
    },
    {
      kind: 'api-operation',
      sourceId: 'methods',
      method: 'GET',
      path: '/api/loans/{id}',
      line: 4,
      syntax: 'document-route',
    },
  ])
  assert.equal(report.sources[0]?.status, 'partial')
})

test('backend inventory recognizes literal JavaScript, Python and Spring routes without resolving prefixes', () => {
  const report = discoverInventory([
    {
      id: 'express',
      kind: 'backend',
      path: 'router.ts',
      content: [
        '// router.get("/comment", read)',
        'app.use("/v2", router)',
        'router.post("/api/emprestar", create)',
        'router.route("/api/loans/:id").get(read).delete(remove)',
        'router.get("/prefix" + suffix, read)',
        'client.get("/outbound", request)',
        'app.get("configName")',
        'router.get("https://example.test/outbound", proxy)',
        'const label = \'router.put("/in-a-string", save)\'',
      ].join('\n'),
    },
    {
      id: 'python',
      kind: 'backend',
      path: 'router.py',
      content: [
        '"""',
        '@router.get("/docstring")',
        '"""',
        'router = APIRouter(prefix="/v2")',
        '@router.get("/loans/{loan_id}", response_model=Loan)',
        '@router.post(f"/{entity}")',
        '# @router.get("/comment")',
      ].join('\n'),
    },
    {
      id: 'spring',
      kind: 'backend',
      path: 'Loans.java',
      content: [
        '@RequestMapping("/v2")',
        'class Loans {',
        '  @PostMapping(path = "/loans")',
        '  @GetMapping("/loans/" + variable)',
        '  @DeleteMapping("/loans/{id}")',
        '}',
      ].join('\n'),
    },
  ])

  assert.deepEqual(report.items, [
    {
      kind: 'api-operation',
      sourceId: 'express',
      method: 'POST',
      path: '/api/emprestar',
      line: 3,
      syntax: 'javascript-route',
    },
    {
      kind: 'api-operation',
      sourceId: 'express',
      method: 'GET',
      path: '/api/loans/:id',
      line: 4,
      syntax: 'javascript-route',
    },
    {
      kind: 'api-operation',
      sourceId: 'express',
      method: 'DELETE',
      path: '/api/loans/:id',
      line: 4,
      syntax: 'javascript-route',
    },
    {
      kind: 'api-operation',
      sourceId: 'python',
      method: 'GET',
      path: '/loans/{loan_id}',
      line: 5,
      syntax: 'python-route',
    },
    {
      kind: 'api-operation',
      sourceId: 'spring',
      method: 'POST',
      path: '/loans',
      line: 3,
      syntax: 'spring-mapping',
    },
    {
      kind: 'api-operation',
      sourceId: 'spring',
      method: 'DELETE',
      path: '/loans/{id}',
      line: 5,
      syntax: 'spring-mapping',
    },
  ])
  assert.ok(report.sources.every(({ status }) => status === 'partial'))
})

test('fixtures preserve heterogeneous field shapes without copying any leaf values', () => {
  const content = JSON.stringify([
    { code: 'synth-literal-string', quantity: 917541, shipping: null },
    { code: 917682, accepted: true, nested: [], '/literal': {} },
  ])
  const report = discoverInventory([{ id: 'fixtures', kind: 'fixture', content }])

  assert.equal(report.sources[0]?.status, 'enumerated')
  const shapes = report.items.map((item) => {
    assert.equal(item.kind, 'fixture-shape')
    return [item.field, item.valueType]
  })
  assert.deepEqual(shapes, [
    [[], 'array'],
    [[null], 'object'],
    [[null, '/literal'], 'object'],
    [[null, 'accepted'], 'boolean'],
    [[null, 'code'], 'number'],
    [[null, 'code'], 'string'],
    [[null, 'nested'], 'array'],
    [[null, 'quantity'], 'number'],
    [[null, 'shipping'], 'null'],
  ])
  assert.doesNotMatch(JSON.stringify(report), /synth-literal-string|917541|917682/)
})

test('hashes are stable across source ordering while each source keeps its parser and provenance', () => {
  const content = 'def test_orders():\n    assert order is not None'
  const sources: InventorySource[] = [
    { id: 'python', kind: 'test', path: 'orders.py', content },
    { id: 'other-python', kind: 'test', path: 'copy.py', content },
    { id: 'javascript', kind: 'test', path: 'orders.js', content },
  ]
  const report = discoverInventory(sources)
  const reordered = discoverInventory([...sources].reverse())

  assert.deepEqual(report, reordered)
  assert.equal(new Set(report.sources.map((source) => source.contentSha256)).size, 1)
  assert.match(report.sources[0]?.contentSha256 ?? '', /^[0-9a-f]{64}$/)
  assert.deepEqual(
    report.sources.map(({ id, itemCount }) => [id, itemCount]),
    [
      ['javascript', 0],
      ['other-python', 2],
      ['python', 2],
    ],
  )
  assert.throws(() => discoverInventory([...sources, ...sources]), /IDs must be unique/)
})

test('bounded discovery reports incomplete output and never includes the unread source body', () => {
  const report = discoverInventory([
    { id: 'huge', kind: 'document', content: 'material-outside-limit '.repeat(65_536) },
    { id: 'many', kind: 'document', content: '# Heading\n'.repeat(1001) },
  ])

  assert.equal(report.sources[0]?.status, 'unreadable')
  assert.deepEqual(report.sources[0]?.notes, ['source-size-limit-reached'])
  assert.equal(report.sources[1]?.itemCount, 1000)
  assert.equal(report.sources[1]?.status, 'partial')
  assert.ok(report.sources[1]?.notes.includes('item-limit-reached'))
  assert.equal(report.items.length, 1000)
  assert.doesNotMatch(JSON.stringify(report), /material-outside-limit/)
})
