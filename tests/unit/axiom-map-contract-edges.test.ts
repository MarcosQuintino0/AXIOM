import assert from 'node:assert/strict'
import { test } from 'node:test'

import { contractCases } from '../../src/modules/axiom/coverage/contract-cases.js'
import { Decimal, exactJson } from '../../src/modules/axiom/coverage/contract-decimal.js'
import { attemptsOf, describe } from '../../src/modules/axiom/coverage/contract-values.js'
import type { Area } from '../../src/modules/axiom/coverage/model.js'
import type { SourceFile } from '../../src/modules/axiom/coverage/sources.js'

type Json = Record<string, unknown>

const area: Area = {
  ...{ id: 'a-books', layer: 'backend', module: 'Books', name: 'Send book', file: 'demo:api.json' },
  ...{ detail: 'POST /books', path: '/books', method: 'POST' },
}
const source = (content: string): SourceFile => ({
  ...{ key: 'demo:api.json', path: 'api.json', kind: 'contract', digest: '', changed: 0, content },
})
const responses = { 201: {}, 400: {} }
const read = (operation: Json, item: Json = {}, document: Json = {}) =>
  contractCases(
    [area],
    [
      source(
        JSON.stringify({
          ...document,
          paths: { '/books': { ...item, post: { responses, ...operation } } },
        }),
      ),
    ],
  )
const json = (schema: unknown) => ({
  requestBody: { content: { 'application/json': { schema } } },
})
const body = (properties: Json, more: Json = {}) => json({ type: 'object', properties, ...more })
const query = (...parameters: Json[]) => ({ parameters })

type Found = ReturnType<typeof read>
/** Calculated values of one field, such as `min: 1 ok`. */
const values = (found: Found, field: string) =>
  Object.fromEntries(
    found.cases
      .filter((item) => item.state === 'defined' && item.title.startsWith(`${field} · `))
      .map((item) => [
        item.kind,
        `${item.input} ${item.expected.startsWith('Aceitar') ? 'ok' : 'no'}`,
      ]),
  )
const missing = (found: Found, kind: string) =>
  found.cases.filter((item) => item.kind === kind).map((item) => item.missing)
const ruleText = (found: Found, field: string) =>
  found.rules.find((rule) => rule.text.startsWith(`${field}: `))?.text ?? ''
const range = (schema: Json) => {
  const {
    min,
    max,
    'below-min': below,
    'above-max': above,
  } = values(read(body({ n: schema })), 'n')
  return [below, min, max, above]
}

test('decimal numbers keep every digit', () => {
  const text = (value: unknown) => Decimal.of(value)?.toString()
  assert.equal(text('9223372036854775807'), '9223372036854775807')
  assert.equal(text(4e-7), '0.0000004')
  assert.equal(text(1e21), '1000000000000000000000')
  assert.equal(text('-0.50'), '-0.5')
  for (const value of ['1e9999', 'text', Number.NaN, null]) assert.equal(text(value), undefined)
  const parsed = exactJson('\uFEFF[9223372036854775807, 1.5, 1e999, 0.12345678901234567891]')
  assert.equal(JSON.stringify(parsed), '["9223372036854775807",1.5,null,"0.12345678901234567891"]')
})

test('a limit above the safe integers is exact on both sides', () => {
  const content = JSON.stringify({
    paths: { '/books': { post: { ...body({ n: { type: 'integer', maximum: 77 } }), responses } } },
  }).replace('77', '9223372036854775807')
  const found = values(contractCases([area], [source(content)]), 'n')
  assert.equal(found.max, '9223372036854775807 ok')
  assert.equal(found['above-max'], '9223372036854775808 no')
})

test('valid numbers respect the type, the multiple and both limits', () => {
  assert.deepEqual(range({ type: 'integer', minimum: 1, maximum: 99, multipleOf: 5 }), [
    ...['0 no', '5 ok', '95 ok', '100 no'],
  ])
  assert.deepEqual(range({ type: 'integer', minimum: 1.5, exclusiveMaximum: 10.5 }), [
    ...['1 no', '2 ok', '10 ok', '11 no'],
  ])
  assert.deepEqual(range({ type: 'integer', minimum: -7, maximum: 7, multipleOf: 1.5 }), [
    ...['-9 no', '-6 ok', '6 ok', '9 no'],
  ])
  assert.deepEqual(range({ type: 'number', exclusiveMinimum: 0, exclusiveMaximum: 0.005 }), [
    ...['0 no', '0.001 ok', '0.004 ok', '0.005 no'],
  ])
  assert.deepEqual(range({ type: 'number', exclusiveMinimum: 0, exclusiveMaximum: 0.001 }), [
    ...['0 no', '0.0001 ok', '0.0009 ok', '0.001 no'],
  ])
  assert.equal(range({ type: 'number', minimum: 0.0000004 })[1], '0.0000004 ok')
})

test('the most restrictive of two limits is in force', () => {
  const both = {
    type: 'integer',
    minimum: 0,
    exclusiveMinimum: 5,
    maximum: 9,
    exclusiveMaximum: 20,
  }
  assert.deepEqual(range(both), ['5 no', '6 ok', '9 ok', '10 no'])
  const flags = { type: 'integer', minimum: 0, exclusiveMinimum: true, maximum: 9 }
  assert.deepEqual(range({ ...flags, exclusiveMaximum: false }), ['0 no', '1 ok', '9 ok', '10 no'])
})

test('limits without a value between them accept nothing and ask', () => {
  for (const schema of [
    { type: 'integer', minimum: 9, maximum: 1 },
    { type: 'integer', minimum: 1, maximum: 4, multipleOf: 5 },
    { type: 'string', minLength: 4, maxLength: 2 },
  ]) {
    const found = read(body({ n: schema }, { required: ['n'] }))
    assert.ok(!Object.values(values(found, 'n')).some((value) => value.endsWith('ok')))
    assert.match(missing(found, 'restricted').join(), /nenhum valor cabe/)
  }
})

test('a limit that cannot be read is named and nothing at the limits is valid', () => {
  const found = read(
    body({
      n: { type: 'integer', minimum: 1, maximum: '10' },
      m: { type: 'number', maximum: 10, multipleOf: 0 },
      t: { type: 'string', maxLength: 10, minLength: -1 },
      e: { type: 'integer', exclusiveMinimum: true },
    }),
  )
  for (const field of ['n', 'm', 't'])
    assert.deepEqual(
      Object.entries(values(found, field)).filter(([, value]) => value.endsWith('ok')),
      [['absent', 'Campo ausente ok']],
    )
  assert.equal(values(found, 'n')['below-min'], '0 no')
  const asked = missing(found, 'restricted').join(' ')
  for (const name of ['maximum', 'multipleOf', 'minLength', 'exclusiveMinimum'])
    assert.match(asked, new RegExp(`${name} não foi calculado`))
})

test('a text of the right size is not valid when another restriction exists', () => {
  const found = read(
    body({
      code: { type: 'string', maxLength: 9, pattern: '^A' },
      mail: { type: 'string', maxLength: 60, format: 'email' },
      key: { type: 'string', maxLength: 8, format: 'password' },
      state: { type: 'string', minLength: 2, maxLength: 2, enum: ['AA', 'BB'] },
    }),
  )
  for (const field of ['code', 'mail']) {
    assert.equal(values(found, field)['max-length'], undefined)
    assert.match(values(found, field)['above-length'] ?? '', /caracteres no$/)
  }
  // `password` only changes how a form shows the text.
  assert.equal(values(found, 'key')['max-length'], 'Texto com 8 caracteres ok')
  assert.equal(values(found, 'state')['max-length'], undefined)
  assert.ok(values(found, 'state')['outside-list'])
  assert.equal(missing(found, 'restricted').length, 2)
})

test('a numeric format only blocks values that it cannot hold', () => {
  assert.equal(range({ type: 'integer', format: 'int32', maximum: 2147483647 })[2], '2147483647 ok')
  assert.equal(range({ type: 'integer', format: 'int32', maximum: 2147483648 })[2], undefined)
  assert.equal(range({ type: 'number', format: 'money', maximum: 5 })[2], undefined)
})

test('a number in range but outside the list is not valid', () => {
  const schema = { type: 'integer', minimum: 1, maximum: 12, enum: [2, 6] }
  assert.deepEqual(range(schema), ['0 no', undefined, undefined, '13 no'])
})

test('a value sent as text is never refused for its type', () => {
  const parameter = (name: string, place: string, type: string) => ({
    ...{ name, in: place, required: true, schema: { type } },
  })
  const found = read(
    query(
      parameter('word', 'query', 'string'),
      parameter('page', 'query', 'integer'),
      parameter('X-Branch', 'header', 'string'),
    ),
  )
  assert.deepEqual(values(found, 'word'), { absent: 'Campo ausente no' })
  assert.deepEqual(values(found, 'page'), {
    ...{ absent: 'Campo ausente no', type: 'texto no', fraction: '1.5 no' },
  })
  assert.deepEqual(values(found, 'X-Branch'), { absent: 'Campo ausente no' })
  const header = found.cases.find((item) => item.title.startsWith('X-Branch'))
  assert.match(header?.steps.join(' ') ?? '', /Retire o cabeçalho X-Branch do pedido/)
  assert.doesNotMatch(ruleText(found, 'word'), /nulo/)
})

test('a field that only answers bring is not required in the request', () => {
  const found = read(body({ id: { type: 'integer', readOnly: true } }, { required: ['id'] }))
  assert.equal(ruleText(found, 'id'), 'id: número inteiro, somente na resposta.')
  assert.deepEqual(
    found.cases.map((item) => item.kind),
    ['valid'],
  )
})

test('the parameter of the operation replaces the one of the address', () => {
  const limit = (maximum: number, name = 'limit', place = 'query') => ({
    ...{ name, in: place, schema: { type: 'integer', maximum } },
  })
  const found = read(query(limit(20), limit(3, 'x-size', 'header')), {
    parameters: [limit(100), limit(9, 'X-Size', 'header'), limit(7, 'other')],
  })
  const tops = found.cases.filter((item) => item.kind === 'max').map((item) => item.input)
  assert.deepEqual(tops, ['20', '3', '7'])
})

test('the same name in the body and in the address gives two rules', () => {
  const schema = { type: 'integer', maximum: 5 }
  const found = read({
    ...body({ status: schema }),
    ...query({ name: 'status', in: 'query', schema: { ...schema, maximum: 9 } }),
  })
  const tops = found.cases.filter((item) => item.kind === 'max')
  assert.deepEqual(tops.map((item) => item.input).toSorted(), ['5', '9'])
  assert.equal(new Set(tops.map((item) => item.id)).size, 2)
  assert.equal(new Set(found.rules.map((rule) => rule.key)).size, found.rules.length)
})

test('inherited fields are read, and a disagreement between parts is a question', () => {
  const document = {
    components: {
      schemas: { Base: { required: ['tax'], properties: { tax: { type: 'string' } } } },
    },
  }
  const base = { $ref: '#/components/schemas/Base' }
  const found = read(body({ name: { type: 'string' } }, { allOf: [base] }), {}, document)
  assert.equal(values(found, 'tax').absent, 'Campo ausente no')
  assert.equal(values(found, 'name').absent, 'Campo ausente ok')
  assert.deepEqual(missing(found, 'unread-body'), [])
  const other = { tax: { type: 'string', maxLength: 3 } }
  const twice = read(body(other, { allOf: [base], additionalProperties: false }), {}, document)
  assert.deepEqual(values(twice, 'tax'), {})
  assert.match(missing(twice, 'compound').join(), /descrições diferentes/)
  assert.match(missing(twice, 'unread-body').join(), /additionalProperties/)
})

test('a body with other conditions only keeps what is refused', () => {
  const found = read(
    body(
      { n: { type: 'integer', minimum: 1 } },
      { oneOf: [{ required: ['n'] }], minProperties: 1 },
    ),
  )
  assert.equal(values(found, 'n').absent, undefined)
  assert.equal(values(found, 'n').min, undefined)
  assert.equal(values(found, 'n')['below-min'], '0 no')
  assert.match(missing(found, 'unread-body').join(), /usa oneOf; usa minProperties/)
})

test('a body that cannot be read says why', () => {
  const reason = (operation: Json) => missing(read(operation), 'unread-body').join()
  assert.match(reason(json({ $ref: 'other.json#/Book' })), /não pôde ser lida/)
  assert.match(reason(json({ type: 'array', items: {} })), /não é um objeto/)
  assert.match(reason(json({ type: 'object' })), /nenhum campo/)
  assert.match(
    reason({ requestBody: { content: { 'text/xml': {} } } }),
    /não há um corpo em JSON.*xml/,
  )
  const loop = { components: { schemas: { A: { allOf: [{ $ref: '#/components/schemas/A' }] } } } }
  const endless = read(json({ $ref: '#/components/schemas/A' }), {}, loop)
  assert.match(missing(endless, 'unread-body').join(), /não pôde ser lida/)
})

test('a long body is read whole up to a limit that is announced', () => {
  const fields = (amount: number) =>
    read(
      body(
        Object.fromEntries(Array.from({ length: amount }, (_, i) => [`f${i}`, { type: 'string' }])),
      ),
    )
  assert.equal(fields(70).rules.length, 71)
  assert.deepEqual(missing(fields(70), 'unread-body'), [])
  assert.match(missing(fields(201), 'unread-body').join(), /tem 201 campos.*200/)
})

test('a required name without a description is still asked about', () => {
  const found = read(body({ a: { type: 'string' } }, { required: ['ghost'] }))
  assert.match(missing(found, 'compound').join(), /ghost .*não pôde ser lida/)
})

test('every declared restriction appears in the rule and changes its text', () => {
  const text = (schema: Json) => ruleText(read(body({ c: { type: 'string', ...schema } })), 'c')
  const list = (last: string) => [...Array.from({ length: 24 }, (_, i) => `V${i}`), last]
  for (const [first, second] of [
    [{ pattern: '^A$' }, { pattern: '^B$' }],
    [{ pattern: 'a'.repeat(201) }, { pattern: 'b'.repeat(201) }],
    [{ format: 'date' }, { format: 'date-time' }],
    [{ const: 'A' }, { const: 'B' }],
    [{ enum: list('X') }, { enum: list('Y') }],
  ] as const)
    assert.notEqual(text(first), text(second))
  assert.match(text({ enum: list('X') }), /V19 e mais 5 \(código/)
  assert.match(text({ const: 'A' }), /valor fixo: A/)
  const odd = read(body({ c: { type: 'string', contentEncoding: 'base64', pattern: 5, enum: [] } }))
  assert.match(ruleText(odd, 'c'), /outras restrições: contentEncoding, enum, pattern/)
  assert.match(missing(odd, 'restricted').join(), /contentEncoding não foi calculado/)
})

test('options that cannot be shown are counted and never published', () => {
  const found = read(
    body({ senha: { type: 'string', enum: ['azul'] }, tag: { type: 'string', enum: ['a', {}] } }),
  )
  assert.doesNotMatch(JSON.stringify(found), /azul/)
  assert.match(ruleText(found, 'senha'), /não mostrados por segurança ou tamanho: 1/)
  assert.equal(values(found, 'senha')['outside-list'], undefined)
  assert.match(ruleText(found, 'tag'), /valores: a \(não mostrados/)
})

test('a nullable field whose list has no null stays unclear', () => {
  const text = (schema: Json) => ruleText(read(body({ c: { type: 'string', ...schema } })), 'c')
  assert.match(text({ nullable: true, enum: ['a'] }), /não está claro se aceita nulo/)
  assert.match(
    text({ type: ['string', 'null'], enum: ['a', null] }),
    /valores: a, null, aceita nulo/,
  )
  assert.match(text({ 'x-nullable': true }), /, aceita nulo/)
})

test('Swagger 2.0 gives the fields of the body and of the parameters', () => {
  const schema = { required: ['name'], properties: { name: { type: 'string', maxLength: 10 } } }
  const found = read(
    query(
      { name: 'payload', in: 'body', schema },
      { name: 'size', in: 'query', type: 'integer', maximum: 4 },
      { name: 'note', in: 'formData', type: 'string', maxLength: 1 },
    ),
  )
  assert.equal(values(found, 'name')['max-length'], 'Texto com 10 caracteres ok')
  assert.equal(values(found, 'size').max, '4 ok')
  assert.equal(values(found, 'note')['max-length'], 'Texto com 1 caractere ok')
})

test('parameters with an uncertain refusal become questions', () => {
  const text = { schema: { type: 'string', maxLength: 5 } }
  const found = read(
    query(
      { name: 'X-Token', in: 'header', required: true, ...text },
      { name: 'id', in: 'path', required: true, ...text },
      { name: 'slug', in: 'path', required: true, schema: { type: 'string' } },
      { name: 'empty', in: 'query', allowEmptyValue: true, ...text },
      { name: 'where', in: 'query', content: {} },
      { $ref: '#/missing' },
      { name: 'odd', in: 'matrix', ...text },
    ),
    { parameters: {} },
  )
  assert.deepEqual(
    found.cases.filter((item) => item.state === 'defined').map((item) => item.kind),
    ['valid'],
  )
  const reasons = missing(found, 'compound')
  assert.equal(reasons.length, 4)
  for (const reason of [/credencial/, /endereço inexistente/, /allowEmptyValue/, /usa content/])
    assert.ok(reasons.some((item) => reason.test(item)))
  assert.match(missing(found, 'unread-parameters').join(), /Quantidade: 3/)
})

test('long or hidden names never join two fields', () => {
  const name = 'n'.repeat(200)
  const found = read(body({ [`${name}a`]: { type: 'string' }, [`${name}b`]: { type: 'string' } }))
  assert.equal(new Set(found.rules.map((rule) => rule.id)).size, 3)
})

test('contracts without the operation give no case', () => {
  for (const content of ['{"paths":', '{"paths":{"/a":1,"/a":2}}', '[]', '{"paths":{"/books":{}}}'])
    assert.deepEqual(contractCases([area], [source(content)]), { rules: [], cases: [] })
  assert.deepEqual(contractCases([{ ...area, file: 'demo:other' }], [source('{}')]).cases, [])
})

test('missing or doubled answers are questions, and no case expects them', () => {
  const found = read({
    ...body({ n: { type: 'integer', minimum: 1 } }),
    responses: { default: {} },
  })
  assert.deepEqual(
    found.cases.map((item) => item.kind),
    ['no-success', 'no-refusal'],
  )
  const silent = read({ ...body({ n: { type: 'integer' } }), responses: undefined })
  assert.equal(silent.cases.filter((item) => item.state === 'defined').length, 0)
})

test('a field described by hand keeps working without the new details', () => {
  const field = { field: 'x', required: false, review: false, limits: {}, type: 'boolean' }
  assert.equal(describe(field), 'x: verdadeiro ou falso, opcional, não aceita nulo.')
  assert.deepEqual(
    attemptsOf(field).map((attempt) => attempt.kind),
    ['absent', 'type', 'null'],
  )
})
