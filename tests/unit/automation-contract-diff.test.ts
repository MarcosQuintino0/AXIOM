import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  type ContractChange,
  diffContracts,
} from '../../src/modules/automation/maintenance/contract-diff.js'

type Json = Record<string, unknown>

const openapi = (paths: Json, extra: Json = {}) => ({ openapi: '3.1.0', paths, ...extra })
const content = (schema: unknown) => ({ 'application/json': { schema } })
const requestDoc = (schema: unknown, extra: Json = {}) =>
  openapi({ '/orders': { post: { requestBody: { content: content(schema) } } } }, extra)
const responseDoc = (schema: unknown) =>
  openapi({ '/orders': { get: { responses: { '200': { content: content(schema) } } } } })
const object = (properties: Json, required: string[] = []) => ({
  type: 'object',
  properties,
  required,
})
const brief = (changes: ContractChange[]) =>
  changes.map((change) => [change.kind, change.risk, change.field ?? ''])

function reordered(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reordered)
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(
    Object.entries(value)
      .reverse()
      .map(([key, item]) => [key, reordered(item)]),
  )
}

// [title, before, after, request expectation, response expectation]
type Row = [string, unknown, unknown, string[], string[]]
const text = { type: 'string' }
const integer = { type: 'integer' }

const rows: Row[] = [
  [
    'widened type',
    integer,
    { type: 'number' },
    ['type-changed compatible'],
    ['type-changed breaking'],
  ],
  [
    'narrowed type',
    { type: 'number' },
    integer,
    ['type-changed breaking'],
    ['type-changed compatible'],
  ],
  ['disjoint type', text, integer, ['type-changed breaking'], ['type-changed breaking']],
  ['declared type', {}, text, ['type-changed breaking'], ['type-changed compatible']],
  [
    'nullable 3.0',
    text,
    { type: 'string', nullable: true },
    ['nullability-changed compatible'],
    ['nullability-changed breaking'],
  ],
  [
    'null removed from 3.1 type list',
    { type: ['string', 'null'] },
    text,
    ['nullability-changed breaking'],
    ['nullability-changed compatible'],
  ],
  [
    'format added',
    text,
    { ...text, format: 'uuid' },
    ['format-changed breaking'],
    ['format-changed compatible'],
  ],
  [
    'format removed',
    { ...text, format: 'uuid' },
    text,
    ['format-changed compatible'],
    ['format-changed ambiguous'],
  ],
  [
    'format replaced',
    { ...text, format: 'date' },
    { ...text, format: 'uuid' },
    ['format-changed ambiguous'],
    ['format-changed ambiguous'],
  ],
  [
    'enum value removed',
    { enum: ['a', 'b'] },
    { enum: ['a'] },
    ['enum-changed breaking'],
    ['enum-changed compatible'],
  ],
  [
    'enum value added',
    { enum: ['a'] },
    { enum: ['b', 'a'] },
    ['enum-changed compatible'],
    ['enum-changed ambiguous'],
  ],
  [
    'enum introduced',
    text,
    { ...text, enum: ['a'] },
    ['enum-changed breaking'],
    ['enum-changed compatible'],
  ],
  [
    'enum dropped',
    { ...text, enum: ['a'] },
    text,
    ['enum-changed compatible'],
    ['enum-changed ambiguous'],
  ],
  [
    'higher minimum',
    { minimum: 1 },
    { minimum: 2 },
    ['limit-changed breaking'],
    ['limit-changed compatible'],
  ],
  [
    'higher maximum',
    { maximum: 1 },
    { maximum: 2 },
    ['limit-changed compatible'],
    ['limit-changed ambiguous'],
  ],
  [
    'exclusive flag 3.0',
    { maximum: 9 },
    { maximum: 9, exclusiveMaximum: true },
    ['limit-changed breaking'],
    ['limit-changed compatible'],
  ],
  [
    'exclusive flag dropped',
    { minimum: 9, exclusiveMinimum: true },
    { minimum: 9 },
    ['limit-changed compatible'],
    ['limit-changed ambiguous'],
  ],
  [
    'numeric exclusive minimum',
    { minimum: 1 },
    { exclusiveMinimum: 1 },
    ['limit-changed breaking'],
    ['limit-changed compatible'],
  ],
  ['weaker numeric exclusive bound', { minimum: 5 }, { minimum: 5, exclusiveMinimum: 1 }, [], []],
  [
    '3.0 and 3.1 exclusive forms',
    { minimum: 1, exclusiveMinimum: true },
    { exclusiveMinimum: 1 },
    [],
    [],
  ],
  [
    'shorter maximum length',
    { maxLength: 9 },
    { maxLength: 3 },
    ['limit-changed breaking'],
    ['limit-changed compatible'],
  ],
  ['zero minimum length', {}, { minLength: 0 }, [], []],
  [
    'minimum items added',
    {},
    { minItems: 1 },
    ['limit-changed breaking'],
    ['limit-changed compatible'],
  ],
  [
    'maximum items removed',
    { maxItems: 4 },
    {},
    ['limit-changed compatible'],
    ['limit-changed ambiguous'],
  ],
  [
    'coarser multiple',
    { multipleOf: 2 },
    { multipleOf: 4 },
    ['limit-changed breaking'],
    ['limit-changed compatible'],
  ],
  [
    'finer multiple',
    { multipleOf: 4 },
    { multipleOf: 2 },
    ['limit-changed compatible'],
    ['limit-changed ambiguous'],
  ],
  [
    'unrelated multiple',
    { multipleOf: 3 },
    { multipleOf: 2 },
    ['limit-changed ambiguous'],
    ['limit-changed ambiguous'],
  ],
  [
    'new pattern text',
    { pattern: '^a' },
    { pattern: '^b' },
    ['limit-changed ambiguous'],
    ['limit-changed ambiguous'],
  ],
  [
    'additional rule',
    { type: 'object' },
    { type: 'object', additionalProperties: false },
    ['body-changed ambiguous'],
    ['body-changed ambiguous'],
  ],
  ['default', { default: 'a' }, { default: 'b' }, ['body-changed ambiguous'], []],
  [
    'items introduced',
    { type: 'array' },
    { type: 'array', items: text },
    ['body-changed ambiguous'],
    ['body-changed ambiguous'],
  ],
  [
    'malformed keyword',
    { maxLength: 1 },
    { maxLength: 'x' },
    ['unresolved ambiguous'],
    ['unresolved ambiguous'],
  ],
  ['boolean schema', text, false, ['unresolved ambiguous'], ['unresolved ambiguous']],
  [
    'composition',
    { oneOf: [text] },
    { oneOf: [integer] },
    ['unresolved ambiguous'],
    ['unresolved ambiguous'],
  ],
  [
    'annotations only',
    { oneOf: [text], description: 'a', example: 1 },
    { oneOf: [{ ...text, title: 'b' }], summary: 'c' },
    [],
    [],
  ],
]

for (const [title, before, after, request, response] of rows) {
  test(`schema direction: ${title}`, () => {
    const summary = (changes: ContractChange[]) =>
      changes.map((change) => `${change.kind} ${change.risk}`)

    assert.deepEqual(summary(diffContracts(requestDoc(before), requestDoc(after)).changes), request)
    assert.deepEqual(
      summary(diffContracts(responseDoc(before), responseDoc(after)).changes),
      response,
    )
  })
}

test('fields are compared recursively with direction-aware presence and requirement', () => {
  const before = object(
    { gone: text, toggled: text, relaxed: text, list: { type: 'array', items: object({}) } },
    ['relaxed'],
  )
  const after = object(
    {
      toggled: text,
      relaxed: text,
      fresh: text,
      needed: text,
      list: { type: 'array', items: object({ price: integer }) },
    },
    ['needed', 'toggled'],
  )

  assert.deepEqual(brief(diffContracts(requestDoc(before), requestDoc(after)).changes), [
    ['field-added', 'compatible', 'fresh'],
    ['field-removed', 'ambiguous', 'gone'],
    ['field-added', 'compatible', 'list[].price'],
    ['field-added', 'breaking', 'needed'],
    ['field-optional', 'compatible', 'relaxed'],
    ['field-required', 'breaking', 'toggled'],
  ])
  assert.deepEqual(brief(diffContracts(responseDoc(before), responseDoc(after)).changes), [
    ['field-added', 'compatible', 'fresh'],
    ['field-removed', 'breaking', 'gone'],
    ['field-added', 'compatible', 'list[].price'],
    ['field-added', 'compatible', 'needed'],
    ['field-optional', 'breaking', 'relaxed'],
    ['field-required', 'compatible', 'toggled'],
  ])
})

test('a removed request field breaks when the new schema rejects extra fields', () => {
  const before = { ...object({ gone: text }), additionalProperties: false }
  const after = { ...object({}), additionalProperties: false }

  assert.deepEqual(brief(diffContracts(requestDoc(before), requestDoc(after)).changes), [
    ['field-removed', 'breaking', 'gone'],
  ])
})

test('allOf of plain objects is merged and other combinations stay unresolved', () => {
  const split = { allOf: [object({ one: text }, ['one']), object({ two: text })] }
  const whole = object({ one: text, two: integer }, ['one'])
  const clash = { allOf: [object({ one: text }), object({ one: integer })] }

  assert.deepEqual(brief(diffContracts(requestDoc(split), requestDoc(whole)).changes), [
    ['type-changed', 'breaking', 'two'],
  ])
  for (const odd of [clash, { allOf: [text] }, { allOf: 'x' }])
    assert.deepEqual(brief(diffContracts(requestDoc(whole), requestDoc(odd)).changes), [
      ['unresolved', 'ambiguous', ''],
    ])
})

test('local references are followed, recursion terminates and external ones are compared', () => {
  const node = (name: unknown) =>
    requestDoc(
      { $ref: '#/components/schemas/Node' },
      {
        components: {
          schemas: {
            Node: object({ name, child: { $ref: '#/components/schemas/Node' } }),
          },
        },
      },
    )
  const external = (file: string) => requestDoc({ $ref: file })

  assert.deepEqual(diffContracts(node(text), node(text)).changes, [])
  assert.deepEqual(brief(diffContracts(node(text), node(integer)).changes), [
    ['type-changed', 'breaking', 'name'],
  ])
  assert.deepEqual(diffContracts(external('a.json#/A'), external('a.json#/A')).changes, [])
  assert.deepEqual(brief(diffContracts(external('a.json#/A'), external('b.json#/A')).changes), [
    ['unresolved', 'ambiguous', ''],
  ])
})

test('references with siblings are unresolved only when something differs', () => {
  const doc = (length: number, target: unknown) =>
    requestDoc(
      { $ref: '#/components/schemas/A', maxLength: length },
      { components: { schemas: { A: target } } },
    )

  assert.deepEqual(diffContracts(doc(1, text), doc(1, text)).changes, [])
  assert.deepEqual(brief(diffContracts(doc(1, text), doc(1, integer)).changes), [
    ['unresolved', 'ambiguous', ''],
  ])
})

test('very deep schemas are reported as unresolved instead of guessed', () => {
  const nest = (leaf: unknown): unknown => {
    let schema = leaf
    for (let level = 0; level < 20; level += 1) schema = object({ next: schema })
    return schema
  }

  const [change] = diffContracts(requestDoc(nest(text)), requestDoc(nest(integer))).changes

  assert.equal(change?.kind, 'unresolved')
  assert.deepEqual(diffContracts(requestDoc(nest(text)), requestDoc(nest(text))).changes, [])
})

test('parameters are matched by location and name, with path level overrides', () => {
  const doc = (shared: unknown[], own: unknown[]) =>
    openapi({ '/orders': { parameters: shared, get: { parameters: own } } })
  const param = (name: string, extra: Json = {}) => ({ name, in: 'query', schema: text, ...extra })
  const before = doc(
    [param('page', { schema: integer })],
    [param('page'), param('gone'), param('size'), param('soft', { required: true })],
  )
  const after = doc(
    [],
    [
      param('soft'),
      param('size', { required: true, explode: false }),
      param('page'),
      param('must', { required: true }),
      param('may'),
    ],
  )

  assert.deepEqual(brief(diffContracts(before, after).changes), [
    ['parameter-removed', 'ambiguous', 'query.gone'],
    ['parameter-added', 'compatible', 'query.may'],
    ['parameter-added', 'breaking', 'query.must'],
    ['body-changed', 'ambiguous', 'query.size'],
    ['field-required', 'breaking', 'query.size'],
    ['field-optional', 'compatible', 'query.soft'],
  ])
})

test('unreadable parameters are unresolved only when they differ, in any order', () => {
  const doc = (parameters: unknown) => openapi({ '/a': { get: { parameters } } })
  const odd = [{ $ref: 'x.json' }, { $ref: 'y.json' }]

  assert.deepEqual(diffContracts(doc(odd), doc([...odd].reverse())).changes, [])
  assert.deepEqual(brief(diffContracts(doc(odd), doc([odd[0]])).changes), [
    ['unresolved', 'ambiguous', ''],
  ])
  assert.deepEqual(brief(diffContracts(doc('x'), doc('y')).changes), [
    ['unresolved', 'ambiguous', ''],
  ])
})

test('renaming a path parameter keeps the operation', () => {
  const doc = (name: string) =>
    openapi({
      [`/orders/{${name}}`]: { get: { parameters: [{ name, in: 'path', schema: text }] } },
    })

  const diff = diffContracts(doc('id'), doc('orderId'))

  assert.deepEqual(diff.operations, ['GET /orders/{orderId}'])
  assert.deepEqual(diff.changes, [
    {
      operation: 'GET /orders/{orderId}',
      place: 'operation',
      previousOperation: 'GET /orders/{id}',
      kind: 'path-changed',
      risk: 'compatible',
      detail: 'Só o nome de um parâmetro do caminho mudou.',
    },
  ])
})

test('moved operations are paired by operation id or by a single method swap', () => {
  const doc = (path: string, method: string, operationId?: string) =>
    openapi({ [path]: { [method]: operationId ? { operationId } : {} } })
  const moves = (before: Json, after: Json) =>
    diffContracts(before, after).changes.map((change) => [
      change.kind,
      change.risk,
      change.operation,
      change.previousOperation,
    ])

  assert.deepEqual(moves(doc('/a', 'post', 'x'), doc('/a', 'put', 'x')), [
    ['method-changed', 'breaking', 'PUT /a', 'POST /a'],
  ])
  assert.deepEqual(moves(doc('/a', 'get', 'x'), doc('/b', 'get', 'x')), [
    ['path-changed', 'breaking', 'GET /b', 'GET /a'],
  ])
  assert.deepEqual(moves(doc('/a', 'post'), doc('/a', 'put')), [
    ['method-changed', 'ambiguous', 'PUT /a', 'POST /a'],
  ])
  assert.deepEqual(moves(doc('/a', 'post', 'x'), doc('/a', 'put', 'y')), [
    ['operation-removed', 'breaking', 'POST /a', undefined],
    ['operation-added', 'compatible', 'PUT /a', undefined],
  ])
  assert.deepEqual(diffContracts(doc('/a', 'post', 'x'), doc('/b', 'get')).operations, [
    'GET /b',
    'POST /a',
  ])
})

test('unreadable path items and operations are unresolved only when they differ', () => {
  const doc = (ref: string) => openapi({ '/a': { $ref: ref }, '/b': { get: { $ref: ref } } })

  assert.deepEqual(diffContracts(doc('x.json'), doc('x.json')).changes, [])
  assert.deepEqual(
    diffContracts(doc('x.json'), doc('y.json')).changes.map((change) => change.operation),
    ['* /a', 'GET /b'],
  )
})

test('request bodies report presence, requirement and media differences', () => {
  const doc = (requestBody?: unknown) =>
    openapi({ '/a': { post: requestBody === undefined ? {} : { requestBody } } })
  const json = { content: content(text) }
  const summary = (before: unknown, after: unknown) =>
    diffContracts(doc(before), doc(after)).changes.map((change) => [change.kind, change.risk])

  assert.deepEqual(summary(undefined, { ...json, required: true }), [['body-changed', 'breaking']])
  assert.deepEqual(summary(undefined, json), [['body-changed', 'compatible']])
  assert.deepEqual(summary(json, undefined), [['body-changed', 'ambiguous']])
  assert.deepEqual(summary(json, { ...json, required: true }), [['body-changed', 'breaking']])
  assert.deepEqual(summary({ ...json, required: true }, json), [['body-changed', 'compatible']])
  assert.deepEqual(summary(json, { content: {} }), [['body-changed', 'breaking']])
  assert.deepEqual(summary({ content: {} }, json), [['body-changed', 'compatible']])
  assert.deepEqual(summary(json, { ...json, 'x-rule': 1 }), [['body-changed', 'ambiguous']])
  assert.deepEqual(summary({ content: { 'text/csv': {} } }, { content: { 'text/xml': {} } }), [
    ['unresolved', 'ambiguous'],
  ])
  assert.deepEqual(
    summary(json, { content: { 'application/json': { schema: text, encoding: {} } } }),
    [['body-changed', 'ambiguous']],
  )
  assert.deepEqual(summary(json, { content: { 'application/json': 1 } }), [
    ['unresolved', 'ambiguous'],
  ])
  assert.deepEqual(summary({ $ref: 'a.json' }, { $ref: 'b.json' }), [['unresolved', 'ambiguous']])
})

test('response statuses and headers are compared', () => {
  const doc = (responses: unknown) => openapi({ '/a': { get: { responses } } })
  const before = doc({ '200': { description: 'a' }, '404': {}, '500': { $ref: 'a.json' } })
  const after = doc({ '200': { headers: { 'X-A': {} } }, '409': {}, '500': { $ref: 'b.json' } })

  assert.deepEqual(
    diffContracts(before, after).changes.map((change) => [change.status, change.kind, change.risk]),
    [
      ['200', 'body-changed', 'ambiguous'],
      ['404', 'status-removed', 'breaking'],
      ['409', 'status-added', 'ambiguous'],
      ['500', 'unresolved', 'ambiguous'],
    ],
  )
})

test('security uses the effective requirements and their schemes', () => {
  const doc = (security: unknown, type = 'http', global: unknown = undefined) =>
    openapi(
      { '/a': { get: security === undefined ? {} : { security } } },
      { security: global, components: { securitySchemes: { key: { type } } } },
    )
  const summary = (before: Json, after: Json) =>
    diffContracts(before, after).changes.map((change) => [change.kind, change.risk])
  const key = [{ key: ['b', 'a'] }]

  assert.deepEqual(summary(doc(undefined), doc(key)), [['security-changed', 'breaking']])
  assert.deepEqual(summary(doc(key), doc([])), [['security-changed', 'ambiguous']])
  assert.deepEqual(summary(doc(key), doc([{ key: ['a', 'b'] }])), [])
  assert.deepEqual(summary(doc(key), doc(undefined, 'http', key)), [])
  assert.deepEqual(summary(doc(key), doc(key, 'apiKey')), [['security-changed', 'ambiguous']])
})

test('unreadable response maps and content are unresolved only when they differ', () => {
  const doc = (responses: unknown) => openapi({ '/a': { get: { responses } } })
  const summary = (before: unknown, after: unknown) =>
    brief(diffContracts(doc(before), doc(after)).changes)
  const body = (value: unknown) => ({ '200': { content: value } })
  const media = body({ 'application/json': { $ref: 'a.json' } })

  assert.deepEqual(summary({ $ref: 'a.json' }, { $ref: 'a.json' }), [])
  assert.deepEqual(summary({ $ref: 'a.json' }, {}), [['unresolved', 'ambiguous', '']])
  assert.deepEqual(summary(body('x'), body('x')), [])
  assert.deepEqual(summary(body('x'), body('y')), [['unresolved', 'ambiguous', '']])
  assert.deepEqual(summary(media, media), [])
})

test('key and list order never change the output', () => {
  const before = requestDoc(object({ b: { enum: ['x', 'y'] }, a: text }, ['a', 'b']))
  const after = requestDoc(object({ a: integer, b: { enum: ['z'] }, c: text }, ['c', 'a']))
  const expected = JSON.stringify(diffContracts(before, after))

  assert.equal(JSON.stringify(diffContracts(reordered(before), reordered(after))), expected)
  assert.deepEqual(diffContracts(before, reordered(before)), {
    operations: ['POST /orders'],
    changes: [],
    ambiguous: false,
  })
})

test('literal values never reach the output and unsafe names are omitted', () => {
  const secret = 'SENTINEL-VALUE'
  const before = requestDoc(
    object({
      mode: { enum: [secret, 'other'], default: secret, pattern: secret, example: secret },
      size: { maximum: 987654 },
    }),
  )
  const after = requestDoc(
    object({
      mode: { enum: ['other', 'third'], default: 'x', pattern: 'y' },
      size: { maximum: 123456 },
      'bad\nname': text,
      '': text,
    }),
  )

  const output = JSON.stringify(diffContracts(before, after))

  for (const literal of [secret, 'third', '987654', '123456', 'bad'])
    assert.equal(output.includes(literal), false, literal)
  assert.match(output, /\(nome omitido\)/u)
  assert.match(output, /Um valor permitido foi removido\./u)
})

test('counts plural values and reports ambiguity', () => {
  const diff = diffContracts(responseDoc({ enum: [1] }), responseDoc({ enum: [1, 2, 3] }))

  assert.equal(diff.changes[0]?.detail, '2 valores permitidos foram adicionados.')
  assert.equal(diff.ambiguous, true)
})

test('malformed and unsupported documents are refused', () => {
  const valid = openapi({})

  for (const bad of [null, [], 'x', {}, { paths: [] }])
    assert.throws(() => diffContracts(bad, valid), /before document must be an OpenAPI object/u)
  assert.throws(() => diffContracts(valid, { swagger: '2.0', paths: {} }), /Swagger 2\.0/u)
  assert.throws(() => diffContracts(valid, { openapi: '4.0.0', paths: {} }), /OpenAPI 3\.x/u)
  assert.deepEqual(diffContracts(valid, { paths: { 'x-note': {} } }).operations, [])
})

test('distinguishes null-only schemas from an absent constraint and respects exact divisibility', () => {
  const risks = (before: Json, after: Json) =>
    diffContracts(requestDoc(before), requestDoc(after)).changes.map((change) => change.risk)
  assert.ok(risks({}, { type: 'null' }).includes('breaking'))
  assert.ok(risks(text, { type: 'null' }).includes('breaking'))
  assert.ok(risks({ multipleOf: 1 }, { multipleOf: 10000000000.5 }).includes('ambiguous'))
  assert.ok(risks({ multipleOf: 0.1 }, { multipleOf: 0.3 }).includes('breaking'))
})
