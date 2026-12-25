import assert from 'node:assert/strict'
import test from 'node:test'

import { type Collected, compareResponses } from '../../src/modules/performance/api/equivalence.js'
import {
  assertObservedFields,
  bindObservedFields,
} from '../../src/modules/performance/api/observed-fields.js'
import { parseProbeFile, type ProbeFile } from '../../src/modules/performance/api/requests.js'

const API = 'GET /orders'
const FIELD = 'items[].amount'
const FULL = { items: [{ amount: 1 }] }
const EMPTY = { items: [] }

interface Answer {
  status?: number
  /** Raw text of the answer, in place of `json`. */
  text?: string
  json?: unknown
}

const probeFile = (requests: object[] = [{ caminho: '/orders' }], ignorar: string[] = []) =>
  parseProbeFile({ requisicoes: requests, ignorar })

/** One answer for each request of the file, in order. */
const collect = (file: ProbeFile, answers: readonly Answer[]): Collected[] =>
  answers.map(({ status = 200, json, text = JSON.stringify(json) }, index) => {
    const item = file.requisicoes[index]!
    return {
      item,
      requisicao: `${item.metodo} ${item.caminho}`,
      resposta: { status, body: text, contentType: 'application/json' },
    }
  })

const bound = (fields: readonly string[], requests?: object[]) => {
  const file = probeFile(requests)
  bindObservedFields(file, API, fields)
  return file
}

/** Check of both versions. The second one repeats the first unless it is given. */
const check = (file: ProbeFile, before: readonly Answer[], after = before) =>
  assertObservedFields(file, API, collect(file, before), collect(file, after))

const inconclusive = (run: () => void, label?: string) =>
  assert.throws(run, /^Error: Cobertura inconclusiva/, label)

test('equal answers without the field are inconclusive, never approved', () => {
  const lacking = { items: [{ tax: 1 }] }
  const file = bound([FIELD])
  const same = collect(file, [{ json: lacking }])
  assert.equal(compareResponses(same, same, file.ignorar).iguais, 1)
  inconclusive(() => check(file, [{ json: lacking }]))
  check(file, [{ json: FULL }])
})

test('each version has to show the field in its own body', () => {
  const file = bound([FIELD])
  const lacking = { json: { items: [{}] } }
  inconclusive(() => check(file, [{ json: FULL }], [lacking]))
  inconclusive(() => check(file, [lacking], [{ json: FULL }]))
  check(file, [{ json: FULL }], [{ json: { items: [{ amount: 2 }, { amount: 3 }] } }])
})

test('the path is followed through objects, lists and every position', () => {
  const cases: [field: string, shown: unknown, lacking: unknown[]][] = [
    ['total', { total: 0 }, [{}, [], [{ total: 0 }], 'total', 3, null]],
    ['data.total', { data: { total: '' } }, [{ data: null }, { 'data.total': 1 }, { data: [] }]],
    [FIELD, FULL, [EMPTY, {}, { items: [{ amount: 1 }, {}] }, { items: [null] }, { items: {} }]],
    ['[].amount', [{ amount: 1 }, { amount: 2 }], [[], [{ amount: 1 }, {}], { amount: 1 }]],
    ['tags[]', { tags: [null, 'a'] }, [{ tags: [] }, { tags: 'a' }, { tags: { 0: 'a' } }]],
    ['grid[][].v', { grid: [[{ v: 1 }], [{ v: 2 }]] }, [{ grid: [[{ v: 1 }], [{}]] }]],
    ['a[].b[].c', { a: [{ b: [{ c: 1 }] }] }, [{ a: [{ b: [] }] }, { a: [{ b: [{ c: 1 }] }, {}] }]],
  ]
  for (const [field, shown, lacking] of cases) {
    const file = bound([field])
    check(file, [{ json: shown }])
    for (const json of lacking)
      inconclusive(() => check(file, [{ json }]), `${field} in ${JSON.stringify(json)}`)
  }
})

test('an empty inner list gives no example and does not undo the ones of its siblings', () => {
  const file = bound(['a[].b[].c'])
  check(file, [{ json: { a: [{ b: [] }, { b: [{ c: 1 }] }, { b: [] }] } }])
  inconclusive(() => check(file, [{ json: { a: [{ b: [] }, { b: [] }] } }]))
})

test('a final null is present, but an ancestor that is null hides the field', () => {
  check(bound([FIELD]), [{ json: { items: [{ amount: null }] } }])
  inconclusive(() => check(bound(['data.total']), [{ json: { data: null } }]))
})

test('only own properties count', () => {
  for (const field of ['constructor', 'toString', '__proto__', 'data.hasOwnProperty'])
    inconclusive(() => check(bound([field]), [{ json: { data: {} } }]), field)
  check(bound(['__proto__.total']), [{ text: '{"__proto__":{"total":1}}' }])
  inconclusive(() => check(bound(['tags.length']), [{ json: { tags: ['a'] } }]))
})

test('every field of the set is needed', () => {
  const file = bound([FIELD, 'currency'])
  check(file, [{ json: { ...FULL, currency: 'BRL' } }])
  inconclusive(() => check(file, [{ json: FULL }]))
  inconclusive(() => check(file, [{ json: { currency: 'BRL' } }]))
})

test('a body that is not JSON is inconclusive', () => {
  for (const text of ['', 'ok', '{"items":[{"amount":1}]', '<html></html>'])
    inconclusive(() => check(bound([FIELD]), [{ text }]), text)
})

test('any success other than 200 is inconclusive, even with the field', () => {
  for (const status of [201, 202, 204, 206])
    inconclusive(() => check(bound([FIELD]), [{ status, json: FULL }]), String(status))
  inconclusive(() => check(bound([FIELD]), [{ json: FULL }], [{ status: 202, json: FULL }]))
  inconclusive(() => check(bound([FIELD]), [{ json: FULL }], [{ status: 404, json: {} }]))
})

test('one good pair does not make up for another without the field', () => {
  const file = bound([FIELD], [{ caminho: '/orders' }, { caminho: '/orders?page=2' }])
  const full = { json: FULL }
  check(file, [full, full])
  for (const other of [{ json: EMPTY }, { status: 204, text: '' }, { json: { items: [{}] } }]) {
    inconclusive(() => check(file, [full, other]), JSON.stringify(other))
    inconclusive(() => check(file, [other, full]), JSON.stringify(other))
  }
})

test('calls refused by both versions do not count, but one success is needed', () => {
  const file = bound([FIELD], [{ caminho: '/orders?user=x' }, { caminho: '/orders' }])
  const refused = { status: 403, json: { error: 'x' } }
  check(file, [refused, { json: FULL }])
  inconclusive(() => check(file, [refused, refused]))
})

test('mixed requests are judged only on the measured operation', () => {
  const requests = [
    { caminho: '/customers' },
    { metodo: 'POST', caminho: '/orders', leitura: true },
    { caminho: '/orders' },
  ]
  const file = bound([FIELD], requests)
  const others = [{ status: 204, text: '' }, { json: {} }]
  check(file, [...others, { json: FULL }])
  inconclusive(() => check(file, [{ json: FULL }, { json: FULL }, { json: {} }]))
})

test('the binding is not visible in the file nor carried by a copy', () => {
  const file = probeFile()
  const before = { text: JSON.stringify(file), keys: Reflect.ownKeys(file) }
  bindObservedFields(file, API, [FIELD])
  assert.deepEqual({ text: JSON.stringify(file), keys: Reflect.ownKeys(file) }, before)
  inconclusive(() => check(file, [{ json: {} }]))
  check(structuredClone(file), [{ json: {} }])
})

test('a file without a binding is never judged', () => {
  const file = probeFile()
  check(file, [{ json: {} }])
  check(file, [{ status: 204, text: '' }], [])
})

test('later changes to the given list do not shrink the binding', () => {
  const fields = [FIELD, 'currency']
  const file = bound(fields)
  fields.pop()
  inconclusive(() => check(file, [{ json: FULL }]))
})

test('a binding that cannot be verified fails at once and never approves later', () => {
  const cases: [file: ProbeFile, api: string, fields: string[]][] = [
    [probeFile(), API, []],
    [probeFile(), API, ['items[0].amount']],
    [probeFile(), 'GET /other', [FIELD]],
    [probeFile(), 'get /orders', [FIELD]],
    [probeFile([{ caminho: '/orders/1' }]), 'GET /orders/{id}', [FIELD]],
    [probeFile([{ caminho: '/orders' }, { caminho: '/admin/orders' }]), API, [FIELD]],
    [probeFile(undefined, ['items']), API, [FIELD]],
  ]
  for (const [file, api, fields] of cases) {
    const label = `${api} ${fields.join()}`
    inconclusive(() => bindObservedFields(file, api, fields), label)
    const answers = collect(
      file,
      file.requisicoes.map(() => ({ json: FULL })),
    )
    inconclusive(() => assertObservedFields(file, api, answers, answers), label)
  }
})

test('answers of another context are inconclusive', () => {
  const file = bound([FIELD], [{ caminho: '/orders' }, { caminho: '/orders?page=2' }])
  const good = collect(file, [{ json: FULL }, { json: FULL }])
  const judge = (before: Collected[], after: Collected[], api = API) =>
    assertObservedFields(file, api, before, after)
  judge(good, good)
  inconclusive(() => judge(good, good, 'GET /customers'), 'other operation')
  inconclusive(() => judge([], []), 'no answers')
  inconclusive(() => judge(good, good.slice(0, 1)), 'lost answer')
  inconclusive(() => judge(good.slice(0, 1), good.slice(0, 1)), 'answer lost by both')
  inconclusive(() => judge(good, good.toReversed()), 'other order')
  const foreign = collect(structuredClone(file), [{ json: FULL }, { json: FULL }])
  inconclusive(() => judge(foreign, foreign), 'other file')
})

test('the message is the same for every reason and repeats no private data', () => {
  const messageOf = (run: () => void): string => {
    try {
      run()
    } catch (error) {
      if (error instanceof Error) return error.message
    }
    return assert.fail('Expected an error')
  }
  const file = bound(['secretField'])
  const messages = [
    messageOf(() => check(file, [{ json: { secretValue: 1 } }])),
    messageOf(() => check(file, [{ text: 'secretText' }])),
    messageOf(() => bindObservedFields(probeFile(), 'GET /secretPath', ['secretField'])),
  ]
  assert.equal(new Set(messages).size, 1)
  assert.doesNotMatch(messages.join(), /secret|orders/)
})

test('a long path and a long list need no recursion', () => {
  const depth = 2_000
  const nested = '['.repeat(depth) + '{"v":1}' + ']'.repeat(depth)
  check(bound(['[]'.repeat(depth) + '.v']), [{ text: nested }])
  const items = Array.from({ length: 50_000 }, () => ({ amount: 1 }))
  check(bound([FIELD]), [{ json: { items } }])
  inconclusive(() => check(bound([FIELD]), [{ json: { items: [...items, {}] } }]))
})
