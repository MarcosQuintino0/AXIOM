import assert from 'node:assert/strict'
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire, syncBuiltinESMExports } from 'node:module'
import { basename, join } from 'node:path'
import test, { type TestContext } from 'node:test'

import {
  API,
  assertNothingRan,
  day,
  FIELD,
  type LinkWorkspace,
  linkWorkspace,
  refusal,
} from '../support/performance-link.js'
import { contents } from '../support/product-map-evidence.js'

const MODES = [['--rapido'], ['--teste', 'orders.ts']]
const HIDDEN = /exclui um campo de resposta exigido/
const REJECTED = /^Vínculo recusado/
const UNAVAILABLE = /^Vínculo indisponível/
/** First check after the link: the synthetic mission has no database, so nothing ever starts. */
const LOAD_CHECK = /não declara o banco/

const requests = (ignorar: string[]) => ({ ignorar })
const unlinked = ['--api', API, '--equivalencia', 'requests.json']

test('a hidden required field stops both modes before anything runs', async (t) => {
  const lab = await linkWorkspace(t)
  for (const path of ['', 'items', 'items[]', FIELD]) {
    lab.change('requests.json', requests(['updatedAt', path]))
    assert.match(await refusal(lab.root, lab.preview()), HIDDEN)
    for (const mode of MODES)
      assert.match(await refusal(lab.root, lab.compare(mode)), HIDDEN, mode.join(' '))
  }
  assertNothingRan(lab.root)
})

test('legitimate exclusions pass the link and reach the existing load check', async (t) => {
  const lab = await linkWorkspace(t)
  for (const ignorar of [[], ['updatedAt'], ['items[].tax', 'items[0].total', 'total']]) {
    lab.change('requests.json', requests(ignorar))
    assert.match(await lab.preview(), /não prova equivalência nem autoriza execução/)
    for (const mode of MODES) await assert.rejects(lab.compare(mode), LOAD_CHECK)
  }
  assertNothingRan(lab.root)
})

test('without a link the comparison behaves as before', async (t) => {
  const lab = await linkWorkspace(t)
  lab.change('requests.json', requests([FIELD]))
  for (const mode of MODES) await assert.rejects(lab.compare(mode, unlinked), LOAD_CHECK)
  await assert.rejects(lab.compare(['--teste', 'orders.ts'], ['--api', API]), LOAD_CHECK)
})

test('the option is refused wherever it would be ignored', async (t) => {
  const { run, compare } = await linkWorkspace(t)
  const link = ['--vinculo', 'link.json']
  for (const stage of ['conferir', 'mapear', 'medir', 'hipoteses', 'identidade', 'relatorio'])
    await assert.rejects(run([stage, ...link]), /--vinculo só vale em comparar/)
  for (const mode of MODES)
    await assert.rejects(compare(mode, ['--api', API, ...link]), /^Error: Informe --equivalencia/)
  await assert.rejects(compare(['--rapido'], [...unlinked, '--vinculo', '']), /Informe --vinculo/)
  await assert.rejects(run(['identidade', '--api', API]), /--api não se usa nesta etapa/)
  const preview = ['conferir-equivalencia', ...unlinked, ...link]
  await assert.rejects(run([...preview, '--rapido']), /--rapido não se usa nesta etapa/)
})

test('identity and preview write nothing', async (t) => {
  const lab = await linkWorkspace(t)
  const before = contents(lab.root)
  await lab.run(['identidade'])
  await lab.preview()
  assert.deepEqual(contents(lab.root), before)
  assert.equal(existsSync(join(lab.root, '.qa', 'performance')), false)
})

test('the requests file is read once, so the checked content is the compared one', async (t) => {
  const lab = await linkWorkspace(t)
  const fs = createRequire(import.meta.url)('node:fs') as {
    readFileSync: (path: unknown, ...rest: unknown[]) => unknown
  }
  const original = fs.readFileSync
  let reads = 0
  t.mock.method(fs, 'readFileSync', (path: unknown, ...rest: unknown[]) => {
    if (typeof path === 'string' && basename(path) === 'requests.json') reads++
    return original(path, ...rest)
  })
  syncBuiltinESMExports()
  t.after(() => {
    t.mock.restoreAll()
    syncBuiltinESMExports()
  })
  for (const mode of MODES) {
    reads = 0
    await assert.rejects(lab.compare(mode), LOAD_CHECK)
    assert.equal(reads, 1, mode.join(' '))
  }
})

/** Changes that must be refused before the knowledge store is opened. */
const mismatches: [string, (lab: LinkWorkspace) => void][] = [
  ['blind link', ({ change }) => change('link.json', { blind: true })],
  ['unspecified blindness', ({ change }) => change('link.json', { blind: undefined })],
  ['unknown schema', ({ change }) => change('link.json', { schema: 2 })],
  ['unknown field', ({ change }) => change('link.json', { note: 'x' })],
  ['another mission', ({ change }) => change('link.json', { missionDigest: '0'.repeat(64) })],
  ['another original', ({ change }) => change('link.json', { originalDigest: '0'.repeat(64) })],
  ['another operation', ({ change }) => change('link.json', { api: 'GET /carts' })],
  ['path outside the root', ({ change }) => change('link.json', { map: '../map.json' })],
  ['missing map', ({ change }) => change('link.json', { map: 'absent.json' })],
  ['blind request', ({ change }) => change('request.json', { blind: true })],
  ['another revision', ({ change }) => change('request.json', { revision: 'r2' })],
  ['another scope file', ({ change }) => change('request.json', { scopeFile: 'other.json' })],
  ['map without knowledge', ({ change }) => change('map.json', { knowledge: undefined })],
  [
    'criterion of the screen',
    ({ change, criterion }) =>
      change('map.json', { criteria: [{ ...criterion, layer: 'frontend' }] }),
  ],
  [
    'criterion of another operation',
    ({ change, criterion }) =>
      change('map.json', { criteria: [{ ...criterion, operation: 'GET /admin/orders' }] }),
  ],
]

test('a link that does not match is refused without reading knowledge', async (t) => {
  const lab = await linkWorkspace(t)
  // Without the store and the grant, only a refusal that comes first can say "recusado".
  rmSync(join(lab.root, '.qa', 'knowledge'), { recursive: true })
  rmSync(join(lab.root, 'grant.json'))
  assert.match(await refusal(lab.root, lab.preview()), UNAVAILABLE)
  for (const [name, alter] of mismatches) {
    alter(lab)
    assert.match(await refusal(lab.root, lab.preview()), REJECTED, name)
    for (const file of ['link.json', 'request.json', 'map.json']) lab.change(file)
  }
})

test('the link follows the delivery and the code of the original', async (t) => {
  const lab = await linkWorkspace(t)
  const other = {
    organization: 'north',
    product: 'orders-lab',
    version: '3.2',
    environment: 'lab',
    profile: 'synthetic',
    components: { api: 'api-7' },
  }
  lab.change('link.json', { delivery: other })
  assert.match(await refusal(lab.root, lab.preview()), REJECTED)
  // The three files agree with each other, but on a product that is not the one of the mission.
  for (const name of ['link.json', 'map.json', 'request.json'])
    lab.change(name, { delivery: { ...other, product: 'carts-lab' } })
  assert.match(await refusal(lab.root, lab.preview()), REJECTED)
  for (const name of ['link.json', 'map.json', 'request.json']) lab.change(name)
  await lab.preview()
  writeFileSync(join(lab.root, 'original', 'server.cjs'), '// another build\n')
  assert.match(await refusal(lab.root, lab.preview()), REJECTED)
})

async function unavailable(t: TestContext, options: Parameters<typeof linkWorkspace>[1]) {
  const lab = await linkWorkspace(t, options)
  assert.match(await refusal(lab.root, lab.preview()), UNAVAILABLE, JSON.stringify(options))
}

test('only a current approval supports the link', async (t) => {
  await unavailable(t, { reviewed: false })
  // The approval ended yesterday: neither a current nor a backdated grant revives it.
  const expired = { recordedOn: day(-2), validTo: day(-1) }
  await unavailable(t, expired)
  await unavailable(t, { ...expired, grantedOn: day(-1) })
  await unavailable(t, { grantedOn: day(1) })
})

test('a declared approval, a refutation and a revocation never count as authority', async (t) => {
  const declared = await linkWorkspace(t, { reviewed: false })
  const criteria = [{ ...declared.criterion, authority: 'approved', reviewer: 'anita' }]
  declared.change('map.json', { criteria })
  assert.match(await refusal(declared.root, declared.preview()), UNAVAILABLE)
  for (const action of ['refute', 'revoke'] as const) {
    const lab = await linkWorkspace(t)
    await lab.preview()
    lab.knowledge[action]()
    assert.match(await refusal(lab.root, lab.preview()), UNAVAILABLE, action)
  }
})

test('a blind or narrower grant closes the link', async (t) => {
  const lab = await linkWorkspace(t)
  for (const change of [{ blind: true }, { sources: ['reviews'] }, { version: '3.2' }]) {
    lab.change('grant.json', change)
    assert.match(await refusal(lab.root, lab.preview()), UNAVAILABLE)
  }
})

test('the field comes only from the exact structured claim', async (t) => {
  const key = `response-field:${API}#${FIELD}`
  for (const claim of [
    { key, value: 'optional' },
    { key: 'items[].total', value: 'required' },
    { key: `response-field:GET /admin/orders#${FIELD}`, value: 'required' },
    { key: `response-field:${API}#items[0].total`, value: 'required' },
    { key: `response-field:${API}#`, value: 'required' },
  ])
    await unavailable(t, { claim })
})

test('requests of another operation or an unreadable file are refused', async (t) => {
  const lab = await linkWorkspace(t)
  lab.change('requests.json', { requisicoes: [{ caminho: '/admin/orders' }] })
  assert.match(await refusal(lab.root, lab.preview()), /GET de caminho fixo/)
  lab.change('requests.json', { requisicoes: [] })
  assert.match(await refusal(lab.root, lab.preview()), /não pôde ser lido ou é inválido/)
  lab.change('requests.json')
  const swapped = [...unlinked, '--vinculo', 'link.json', '--alterada', 'original']
  const command = lab.run(['comparar', '--rapido', ...swapped, '--original', 'alterada'])
  assert.match(await refusal(lab.root, command), /precisa ser a "original"/)
})

test('the same references have different effects depending on what was judged', async (t) => {
  for (const verdict of ['confirmed', 'refuted'] as const) {
    const lab = await linkWorkspace(t)
    const id = lab.knowledge.examine('sample', verdict)
    assert.match(await lab.preview(), /Nenhuma exclusão/)
    lab.change('requests.json', requests([FIELD]))
    await assert.rejects(lab.preview(), HIDDEN)
    lab.change('map.json', {
      knowledge: {
        scopeFile: 'grant.json',
        references: [
          { criterion: 'amount', item: 'amount-rule', decision: id, digest: lab.knowledge.digest },
        ],
      },
    })
    assert.match(await refusal(lab.root, lab.preview()), UNAVAILABLE)
    assertNothingRan(lab.root)
  }
  const disputed = await linkWorkspace(t)
  disputed.knowledge.examine('amount-rule', 'refuted')
  assert.match(await refusal(disputed.root, disputed.preview()), UNAVAILABLE)
  assertNothingRan(disputed.root)
})

test('a query or fragment in the base must not swallow the measured path', async (t) => {
  for (const suffix of ['?x=1', '#sample', '?', '#']) {
    const lab = await linkWorkspace(t, { address: 'http://127.0.0.1:9/health' + suffix })
    await assert.rejects(lab.preview(), /GET de caminho fixo/)
    for (const mode of MODES) await assert.rejects(lab.compare(mode), /GET de caminho fixo/)
    assertNothingRan(lab.root)
  }
})
