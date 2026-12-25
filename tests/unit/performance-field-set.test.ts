import assert from 'node:assert/strict'
import fs, { existsSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { basename, join } from 'node:path'
import test from 'node:test'

import { linkedProbeFile } from '../../src/cli/performance-equivalence.js'
import { assertObservedFields } from '../../src/modules/performance/api/observed-fields.js'
import { parseProbeFile } from '../../src/modules/performance/api/requests.js'
import { checkRequiredFields } from '../../src/modules/performance/api/required-field.js'
import { inspectPerformanceMission } from '../../src/modules/performance/shared/mission.js'
import { fieldSetWorkspace, setRefusal, suggest } from '../support/field-set.js'
import { present } from '../support/fixtures.js'
import { API, assertNothingRan, FIELD, linkWorkspace } from '../support/performance-link.js'
import { contents } from '../support/product-map-evidence.js'

const MODES = [['--rapido'], ['--teste', 'orders.ts']]
const HIDDEN = /^Comparação recusada.*sugerir-exclusoes/
const REJECTED = /^Vínculo recusado/
const UNAVAILABLE = /^Vínculo indisponível/
/** First check after the link: the synthetic mission has no database, so nothing ever starts. */
const LOAD_CHECK = /não declara o banco/

const answer = (...remover: number[]) => JSON.stringify({ schema: 1, remover })

test('hiding any field of the set stops the preview and both comparisons', async (t) => {
  const lab = await fieldSetWorkspace(t)
  for (const path of [FIELD, 'items', 'items[]', 'summary', 'summary.count', 'currency', '']) {
    lab.ignore(['updatedAt', path])
    assert.match(await setRefusal(lab.root, lab.preview()), HIDDEN, path)
    for (const mode of MODES)
      assert.match(await setRefusal(lab.root, lab.compare(mode)), HIDDEN, `${path} ${mode[0]}`)
  }
  assertNothingRan(lab.root)
})

test('exclusions that hide no required field are kept', async (t) => {
  const lab = await fieldSetWorkspace(t)
  const allowed = ['updatedAt', 'items[].tax', 'items[0].total', 'summary.page', 'currencyCode']
  for (const ignorar of [[], allowed]) {
    lab.ignore(ignorar)
    assert.match(await lab.preview(), /^Nenhuma exclusão oculta os campos exigidos\./)
    assert.equal(await lab.suggest(), answer())
    for (const mode of MODES) await assert.rejects(lab.compare(mode), LOAD_CHECK)
  }
  assertNothingRan(lab.root)
})

test('the suggestion lists original positions, with ancestors, root and repeats', async (t) => {
  const lab = await fieldSetWorkspace(t)
  const cases: [string[], number[]][] = [
    [['currency'], [1]],
    [
      ['updatedAt', 'items', 'updatedAt', 'items', 'items[].tax'],
      [2, 4],
    ],
    [
      ['summary.page', 'currency', 'items[0].total', '', 'summary', FIELD],
      [2, 4, 5, 6],
    ],
  ]
  for (const [ignorar, expected] of cases) {
    lab.ignore(ignorar)
    assert.equal(await lab.suggest(), answer(...expected))
  }
})

test('taking out only the suggested positions satisfies every later check', async (t) => {
  const lab = await fieldSetWorkspace(t)
  const ignorar = ['updatedAt', 'items[]', 'summary.page', 'currency', '', 'items[]']
  lab.ignore(ignorar)
  const suggested = await lab.suggest()
  assert.equal(suggested, answer(2, 4, 5, 6))
  // Putting any one of the entries back is refused again, so the suggestion has no excess.
  const kept = ['updatedAt', 'summary.page']
  for (const position of [2, 4, 5, 6]) {
    lab.ignore([...kept, ...ignorar.slice(position - 1, position)])
    assert.match(await setRefusal(lab.root, lab.preview()), HIDDEN, String(position))
  }
  lab.ignore(kept)
  assert.equal(await lab.suggest(), answer())
  await lab.preview()
  for (const mode of MODES) await assert.rejects(lab.compare(mode), LOAD_CHECK)
})

test('the suggestion writes nothing and starts nothing', async (t) => {
  const lab = await fieldSetWorkspace(t)
  lab.ignore(['items', 'updatedAt'])
  const before = contents(lab.root)
  await lab.suggest()
  await setRefusal(lab.root, lab.preview())
  assert.deepEqual(contents(lab.root), before)
  assert.equal(existsSync(join(lab.root, '.qa', 'performance')), false)
  assertNothingRan(lab.root)
})

test('one command reads the requests once for the whole set', async (t) => {
  const lab = await fieldSetWorkspace(t)
  const spy = t.mock.method(fs, 'readFileSync')
  syncBuiltinESMExports()
  t.after(() => {
    t.mock.restoreAll()
    syncBuiltinESMExports()
  })
  const reads = () =>
    spy.mock.calls.filter(
      ({ arguments: [path] }) => typeof path === 'string' && basename(path) === 'requests.json',
    ).length
  await lab.suggest()
  assert.equal(reads(), 1)
  for (const mode of MODES) {
    spy.mock.resetCalls()
    await assert.rejects(lab.compare(mode), LOAD_CHECK)
    assert.equal(reads(), 1, mode[0])
  }
})

test('a link of schema 1 keeps its refusal and grants no suggestion', async (t) => {
  const lab = await linkWorkspace(t)
  for (const ignorar of [[], [FIELD]]) {
    lab.change('requests.json', { ignorar })
    assert.match(await setRefusal(lab.root, suggest(lab)), /^Sugestão recusada/)
  }
  assert.equal(
    await setRefusal(lab.root, lab.preview()),
    'Comparação recusada: "ignorar" exclui um campo de resposta exigido por critério aprovado. Retire a exclusão antes de comparar.',
  )
})

test('the suggestion needs the same grant as the comparison', async (t) => {
  const lab = await fieldSetWorkspace(t)
  lab.ignore(['items'])
  for (const fields of [
    { blind: true },
    { operations: [] },
    { operations: ['GET /carts'] },
    { missionDigest: '0'.repeat(64) },
    { scopeFile: 'other.json' },
  ]) {
    lab.link(fields)
    assert.match(await setRefusal(lab.root, lab.suggest()), REJECTED, JSON.stringify(fields))
    assert.match(await setRefusal(lab.root, lab.preview()), REJECTED, JSON.stringify(fields))
  }
  lab.link()
  lab.knowledge.revoke()
  assert.match(await setRefusal(lab.root, lab.suggest()), UNAVAILABLE)
  assertNothingRan(lab.root)
})

test('a field that cannot be checked leaves no partial suggestion', async (t) => {
  const lab = await fieldSetWorkspace(t, ['summary.count', 'items[0].tax'])
  lab.ignore(['summary', 'items'])
  assert.match(await setRefusal(lab.root, lab.suggest()), UNAVAILABLE)
  assert.match(await setRefusal(lab.root, lab.preview()), UNAVAILABLE)
  const file = parseProbeFile({ requisicoes: [{ caminho: '/orders' }], ignorar: ['total'] })
  for (const fields of [[], ['total', 'items.0.tax'], ['a..b', 'total']])
    assert.deepEqual(checkRequiredFields(file, fields), { status: 'unsupported' })
})

test('the stage takes exactly the arguments of the preview', async (t) => {
  const lab = await fieldSetWorkspace(t)
  await assert.rejects(suggest(lab, ['--rapido']), /--rapido não se usa nesta etapa/)
  await assert.rejects(suggest(lab, ['--original', 'original']), /--original não se usa/)
  const unlinked = ['sugerir-exclusoes', '--api', API, '--equivalencia', 'requests.json']
  await assert.rejects(lab.run(unlinked), /^Error: Informe --vinculo/)
})

test('only schema 2 binds observation to the exact requests used by the CLI', async (t) => {
  for (const [workspace, observed] of [
    [fieldSetWorkspace, true],
    [linkWorkspace, false],
  ] as const) {
    const { root } = await workspace(t)
    const loaded = inspectPerformanceMission('missao.json', root)
    const input = {
      api: API,
      original: 'original',
      equivalencia: 'requests.json',
      vinculo: 'link.json',
    }
    const file = await linkedProbeFile(loaded, input)
    const item = present(file.requisicoes[0])
    const capture = (value: unknown) => [
      {
        item,
        requisicao: API,
        resposta: { status: 200, contentType: 'application/json', body: JSON.stringify(value) },
      },
    ]
    const partial = capture({ items: [{ total: 0 }], currency: 'USD' })
    const check = () => assertObservedFields(file, API, partial, partial)
    if (observed) assert.throws(check, /Cobertura inconclusiva/)
    else assert.doesNotThrow(check)
    const complete = capture({ items: [{ total: 0 }], summary: { count: 1 }, currency: 'USD' })
    assert.doesNotThrow(() => assertObservedFields(file, API, complete, complete))
    assert.doesNotMatch(JSON.stringify(file), /summary|currency|total/)
    assertNothingRan(root)
  }
})
