import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { basename, join } from 'node:path'
import { test, type TestContext } from 'node:test'

import type { AgentCall } from '../../src/modules/axiom/claude-agent.js'
import { choose } from '../../src/modules/axiom/coverage/choices.js'
import type { Coverage, CoverageOptions } from '../../src/modules/axiom/coverage/engine.js'
import { type SourceGroup, sourceGroups } from '../../src/modules/axiom/coverage/model.js'
import {
  type FileCache,
  kindsFor,
  readFiles,
  readPackages,
} from '../../src/modules/axiom/coverage/sources.js'
import type { Product } from '../../src/modules/axiom/products.js'
import { manual, openShop, sandbox } from '../support/coverage-product.js'

const mega = 1024 * 1024
/** Barriers of the running test. A failed test must not wait for them when it closes. */
const barriers: (() => void)[] = []

function open(t: TestContext, options: CoverageOptions & { allowed?: boolean } = {}) {
  const box = sandbox()
  const space = openShop(box, options)
  t.after(async () => {
    for (const release of barriers.splice(0)) release()
    await space.close()
    box.dispose()
  })
  const { coverage, product } = space
  assert.ok(coverage && product)
  return { box, space, map: coverage, product }
}
const start = (map: Coverage, version = '1', picked: SourceGroup[] = [...sourceGroups]) =>
  map.start({ version, picked })

/** Names of the files that are opened from now on. */
function watchOpen(t: TestContext) {
  const names: string[] = []
  const real = fs.open
  const spy = t.mock.method(fs, 'open', (...input: Parameters<typeof fs.open>) => {
    names.push(basename(String(input[0])))
    return real(...input)
  })
  syncBuiltinESMExports()
  const stop = () => {
    spy.mock.restore()
    syncBuiltinESMExports()
  }
  t.after(stop)
  return names
}

function gate() {
  let release = () => {}
  const passed = new Promise<void>((done) => {
    release = done
  })
  barriers.push(() => release())
  return { passed, release: () => release() }
}
/** The next readings of a map wait here, after they read the disk. */
function holdReading(t: TestContext, map: Coverage) {
  const real = map.read.bind(map)
  const barrier = gate()
  const reached = gate()
  const spy = t.mock.method(map, 'read', async (...input: Parameters<Coverage['read']>) => {
    const material = await real(...input)
    reached.release()
    await barrier.passed
    return material
  })
  return {
    reached: reached.passed,
    release: barrier.release,
    /** Later readings do not wait. */
    stop: () => spy.mock.restore(),
  }
}
const settled = async (map: Coverage) => {
  const end = Date.now() + 5000
  while (map.update.running && Date.now() < end) await new Promise((done) => setTimeout(done, 5))
  assert.equal(map.update.running, false)
}
const answerOf = (answer: unknown) => ({
  ...{ answer, text: '', remark: '', model: 'fake', session: '' },
  ...{ durationMs: 1, costUsd: undefined },
})
const empty = { cases: [], questions: [], links: [], findings: [] }

test('the total counts bytes and stops before another file is opened', async (t) => {
  const { box, product } = open(t)
  // Two bytes for each character: the limit in characters would let twice as much in.
  const page = 'á'.repeat(mega / 2)
  const names = Array.from(
    { length: 34 },
    (_item, index) => `p${String(index).padStart(2, '0')}.md`,
  )
  for (const name of names) box.write('web', `big/${name}`, page)
  const opened = watchOpen(t)
  const cache: FileCache = new Map()
  const reading = await readFiles(product, { cache })
  const read = names.filter((name) => opened.includes(name))
  assert.equal(read.length, 32)
  assert.ok(!opened.includes('manual.md') && !opened.includes('package.json'))
  assert.equal(cache.size, 32)
  assert.equal(reading.files.length, 32)
  assert.ok(reading.unread.includes('demo/loja:big/p32.md'))
  assert.ok(reading.unread.includes('demo/loja:docs/manual.md'))
  assert.match(reading.gaps[0] ?? '', /passam de 32 MB\. \d+ arquivos ficaram fora/)

  opened.length = 0
  await readFiles(product, { cache })
  assert.deepEqual(opened, [], 'an unchanged reading opens nothing, and the limit still holds')
})

test('a file over its own limit is left out and the others are still read', async (t) => {
  const { box, product } = open(t)
  box.write('web', 'docs/a.md', 'x'.repeat(mega + 1))
  box.write('web', 'docs/b.md', 'x'.repeat(mega))
  const opened = watchOpen(t)
  const { files, unread, gaps } = await readFiles(product)
  assert.deepEqual(unread, ['demo/loja:docs/a.md'])
  assert.ok(files.some((file) => file.path === 'docs/b.md'))
  assert.ok(files.some((file) => file.path === 'docs/manual.md'))
  assert.ok(!opened.includes('a.md'))
  assert.match(gaps.join(' '), /docs\/a\.md não pôde ser lido/)
})

test('a partial reading keeps the rules, the cases and the tests that were known', async (t) => {
  const { box, map } = open(t)
  box.write('qa', 'a.spec.ts', "test('soma', () => { expect(1).toBe(1) })")
  await start(map)
  const before = structuredClone(map.need())
  assert.equal(before.tests.length, 1)
  // The folder comes first, so the documents and the tests known before are not reached.
  const large = JSON.stringify('x'.repeat(mega - 2))
  for (let index = 0; index < 33; index++) box.write('web', `a/openapi${index}.json`, large)
  await map.visit()
  assert.deepEqual(
    map.check.changes.filter((change) => change.kind === 'removed'),
    [],
  )
  await map.refresh()
  const after = map.need()
  assert.deepEqual(after.tests, before.tests)
  assert.deepEqual(map.pending, [])
  for (const rule of before.rules) assert.ok(after.rules.some((item) => item.id === rule.id))
  for (const item of before.cases.filter((entry) => entry.state === 'defined'))
    assert.ok(
      after.cases.some((entry) => entry.id === item.id),
      item.title,
    )
  assert.ok(after.files['demo/loja:docs/manual.md'])
})

test('a file that is really gone is still announced', async (t) => {
  const { box, map } = open(t)
  await start(map)
  box.remove('web', 'docs/manual.md')
  await map.visit()
  assert.deepEqual(
    map.check.changes.map(({ title, kind }) => [title, kind]),
    [['docs/manual.md', 'removed']],
  )
})

test('a list of files that is cut does not say that the others were removed', async (t) => {
  const { box, product } = open(t)
  for (let index = 0; index < 2001; index++) box.write('web', `a/p${index}.md`, 'x')
  const known = [
    ...['demo/loja:docs/manual.md', 'demo/loja:docs/openapi.json', 'demo/loja:a/p0.md'],
    ...['demo/outra:docs/manual.md', 'demo/loja:docs/foto.png'],
  ]
  const kinds = kindsFor(['documents'])
  const { files, unread, gaps } = await readFiles(product, { kinds, known })
  assert.equal(files.length, 2000)
  assert.deepEqual(unread, ['demo/loja:docs/manual.md'])
  assert.match(gaps[0] ?? '', /arquivos demais/)
})

test('the suggested version opens only the package file', async (t) => {
  const { box, space, map } = open(t)
  box.write('web', 'server/package.json', JSON.stringify({ version: '9' }))
  const arrivals = t.mock.method(space, 'arrivals')
  const opened = watchOpen(t)
  assert.equal(await map.suggestedVersion(), '2.4.0')
  assert.deepEqual(opened, ['package.json'])
  assert.equal(arrivals.mock.callCount(), 0)
  assert.deepEqual(
    map.material?.files.map((file) => file.key),
    ['demo/loja:package.json'],
  )

  await start(map)
  const { material } = map
  box.write('web', 'package.json', JSON.stringify({ version: '2.5.0' }))
  assert.equal(await map.suggestedVersion(), '2.5.0')
  assert.equal(map.material, material, 'the reading of the map is not replaced')
})

test('without a readable package there is no suggestion and no failure', async (t) => {
  const { box, map, product } = open(t)
  box.remove('web', 'package.json')
  assert.equal(await map.suggestedVersion(), '')
  const [first] = product.repositories
  assert.ok(first)
  const absent: Product = {
    ...product,
    repositories: [
      { ...first, folder: '' },
      { ...first, folder: join(box.folder, 'nada') },
      { ...first, folder: join(box.folder, 'web', 'index.html') },
    ],
  }
  assert.deepEqual(await readPackages(absent), [])
})

test('sources that were not selected are never opened', async (t) => {
  const { box, space, map } = open(t)
  box.write('web', 'src/server.ts', "app.get('/api/x', handler)")
  box.write('web', 'docs/swagger.yaml', 'openapi: 3.0.0')
  const arrivals = t.mock.method(space, 'arrivals')
  const opened = watchOpen(t)
  const looked = () => opened.splice(0).toSorted()

  await start(map, '1', ['contract'])
  assert.deepEqual(looked(), ['openapi.json', 'package.json', 'server.ts'])
  assert.match(map.need().gaps.join(' '), /YAML/)
  assert.deepEqual([map.material?.knowledge, map.material?.tickets], [[], []])
  await map.visit()
  await map.refresh()
  assert.deepEqual(looked(), [])
  assert.equal(arrivals.mock.callCount(), 0)

  await start(map, '2', ['frontend', 'tickets'])
  assert.deepEqual(looked(), ['index.html'])
  assert.doesNotMatch(map.need().gaps.join(' '), /YAML/)
  assert.ok(arrivals.mock.callCount() > 0)
  await start(map, '3', ['frontend', 'documents'])
  assert.ok(looked().includes('manual.md'))
})

test('a failing knowledge base only matters when the documents are selected', async (t) => {
  const { box, map } = open(t)
  await fs.writeFile(join(box.folder, 'home', 'knowledge.json'), '{')
  await start(map, '1', ['frontend'])
  assert.doesNotMatch(map.need().gaps.join(' '), /Biblioteca/)
  await start(map, '2', ['frontend', 'documents'])
  assert.match(map.need().gaps.join(' '), /A Biblioteca não pôde ser lida/)
  const mark = { digest: 'x', group: 'rules', title: 'Biblioteca' } as const
  const material = await map.read({
    picked: ['frontend', 'documents'],
    files: { 'biblioteca:r1': mark },
  })
  assert.deepEqual(material.unread, ['biblioteca:r1'])
})

test('while a version starts no other action can change the map', async (t) => {
  const calls: AgentCall[] = []
  const claude = async (call: AgentCall) => {
    calls.push(call)
    return answerOf(empty)
  }
  const { map } = open(t, { allowed: true, agents: { claude } })
  await start(map, '1')
  const [item] = map.need().cases.filter((entry) => entry.state === 'defined')
  assert.ok(item)
  const reading = holdReading(t, map)
  const starting = start(map, '2')
  await reading.reached
  assert.throws(() => map.update.start('claude'), /Espere a leitura/)
  assert.throws(() => map.open('1'), /Espere a leitura/)
  await assert.rejects(map.refresh(), /Espere a leitura/)
  await assert.rejects(start(map, '3'), /Espere a leitura/)
  assert.equal(map.need().update, undefined)
  choose(map, item.id, true)
  reading.release()
  await starting
  reading.stop()
  assert.equal(map.need().version, '2')
  assert.deepEqual(map.need().plan, [])
  assert.deepEqual(map.versions.toSorted(), ['1', '2'])
  assert.equal(calls.length, 0)
  map.open('1')
  assert.deepEqual(map.need().plan, [item.id], 'the choice made meanwhile stays in its version')
})

test('a choice made while the same version is read again is not lost', async (t) => {
  const { map } = open(t)
  await start(map)
  const [item] = map.need().cases.filter((entry) => entry.state === 'defined')
  assert.ok(item)
  const reading = holdReading(t, map)
  const again = start(map)
  await reading.reached
  choose(map, item.id, true)
  reading.release()
  await again
  assert.deepEqual(map.need().plan, [item.id])
})

test('a refused or failed action gives its place back', async (t) => {
  const { box, map } = open(t)
  await assert.rejects(start(map, ' '), /versão/)
  await assert.rejects(map.refresh(), /Mapeie o produto/)
  await start(map)
  await fs.rename(join(box.folder, 'web'), join(box.folder, 'fora'))
  await assert.rejects(map.refresh(), /Não foi possível ler a pasta/)
  await map.visit()
  assert.match(map.problem, /Não foi possível ler a pasta/)
  await fs.rename(join(box.folder, 'fora'), join(box.folder, 'web'))
  await map.refresh()
  assert.equal(map.problem, '')
})

for (const change of ['start', 'open'] as const)
  test(`a visit in progress never compares a version left by ${change}`, async (t) => {
    const { box, map } = open(t)
    if (change === 'open') await start(map, '2', ['contract'])
    await start(map, '1', ['frontend', 'documents'])
    box.write('web', 'docs/manual.md', manual.replace('50,00', '60,00'))
    const reading = holdReading(t, map)
    const visit = map.visit()
    await reading.reached
    reading.stop()
    if (change === 'open') map.open('2')
    else await start(map, '2', ['contract'])
    reading.release()
    await visit
    assert.equal(map.need().version, '2')
    assert.deepEqual(map.check.changes, [])
    const kinds = new Set(map.material?.files.map((file) => file.kind))
    assert.deepEqual([kinds.has('contract'), kinds.has('document')], [true, false])
  })

test('a visit that ends during an update leaves the comparison to the end of it', async (t) => {
  const working = gate()
  const asked = gate()
  const claude = async () => {
    asked.release()
    await working.passed
    return answerOf(empty)
  }
  const { map } = open(t, { allowed: true, agents: { claude } })
  await start(map)
  const reading = holdReading(t, map)
  const visit = map.visit()
  await reading.reached
  reading.stop()
  await map.refresh()
  map.update.start('claude')
  await asked.passed
  const { material } = map
  reading.release()
  await visit
  assert.equal(map.material, material)
  working.release()
  await settled(map)
  assert.equal(map.need().update?.status, 'done')
})

test('a cancelled update ignores the answer that arrives later', async (t) => {
  const asked = gate()
  const late = gate()
  const signals: AbortSignal[] = []
  const claude = async (call: AgentCall, signal: AbortSignal) => {
    signals.push(signal)
    asked.release()
    await late.passed
    // type rationale: the context is the JSON that the module under test wrote.
    const { areas } = JSON.parse(call.context) as { areas: { id: string }[] }
    const question = { area: areas[0]?.id, title: 'Qual o prazo?', missing: 'x', source: '' }
    return answerOf({ ...empty, questions: [question] })
  }
  const { map } = open(t, { allowed: true, agents: { claude } })
  await start(map)
  const before = structuredClone(map.need())
  map.update.start('claude')
  await asked.passed
  assert.throws(() => map.open('1'), /Espere a atualização/)
  await assert.rejects(start(map, '2'), /Espere a atualização/)
  map.update.cancel()
  assert.equal(signals[0]?.aborted, true)
  assert.equal(map.update.running, true, 'the place is only free when the agent ends')
  late.release()
  await settled(map)
  const after = map.need()
  assert.equal(after.update?.status, 'cancelled')
  assert.deepEqual(after.cases, before.cases)
  assert.deepEqual(after.analysed, before.analysed)

  // The same answer is applied when nobody cancels it.
  map.update.start('claude')
  await settled(map)
  assert.equal(map.need().update?.status, 'done')
  assert.ok(map.need().cases.some((item) => item.title === 'Qual o prazo?'))
})

test('an update cancelled during the reading never calls the agent', async (t) => {
  let calls = 0
  const claude = async () => {
    calls++
    return answerOf(empty)
  }
  const { map } = open(t, { allowed: true, agents: { claude } })
  await start(map)
  const reading = holdReading(t, map)
  map.update.start('claude')
  await reading.reached
  map.update.cancel()
  reading.release()
  await settled(map)
  assert.equal(calls, 0)
  assert.equal(map.need().update?.status, 'cancelled')
})

test('an answer without every agreed list changes nothing', async (t) => {
  let answer: unknown
  const claude = async () => answerOf(answer)
  const { map } = open(t, { allowed: true, agents: { claude } })
  await start(map)
  const { cases, analysed } = structuredClone(map.need())
  const { findings: _findings, ...partial } = empty
  for (const wrong of [undefined, 'texto', [], partial, { ...empty, links: {} }]) {
    answer = wrong
    map.update.start('claude')
    await settled(map)
    assert.equal(map.need().update?.status, 'failed')
    assert.match(map.need().update?.problem ?? '', /fora do formato/)
    assert.deepEqual([map.need().cases, map.need().analysed], [cases, analysed])
  }
  answer = empty
  map.update.start('claude')
  await settled(map)
  assert.equal(map.need().update?.status, 'done')
})
