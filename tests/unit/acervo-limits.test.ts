import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { parseConfig } from '../../scripts/acervo/config.js'
import { discover } from '../../scripts/acervo/discovery.js'
import { applyPreparation, previewPreparation } from '../../scripts/acervo/preparation.js'
import { readSources } from '../../scripts/acervo/sources.js'
import { publish } from '../../scripts/acervo/staging.js'

const config = {
  organization: 'north',
  product: 'sales',
  version: '2',
  asOf: '2026-12-25',
  component: 'web',
  revision: 'r3',
  blind: false,
  folders: 'all',
}

function fixture(t: TestContext) {
  const base = mkdtempSync(join(tmpdir(), 'acervo-limits-'))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const original = join(base, 'original')
  mkdirSync(original)
  const save = (path: string, content: string) => {
    const file = join(original, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, content)
  }
  const qaRoot = (name: string, changes: object = {}) => {
    const folder = join(base, name)
    mkdirSync(folder)
    writeFileSync(join(folder, 'config.json'), JSON.stringify({ ...config, ...changes }))
    return folder
  }
  return { base, original, save, qaRoot }
}

test('an assessment tree cannot join a collection through discovery or a nested grant', async (t) => {
  const { original, save, qaRoot } = fixture(t)
  save('handbook/intro.md', 'Public reference')
  save('docs/Evals/results/report.md', 'Withheld assessment material')
  save('docs/benchmarks/answers.txt', 'Private control')
  save('docs/performance-benchmarks.md', 'Public metric definitions')
  const result = await discover(original, ['.'])
  assert.deepEqual(result.files, ['docs/performance-benchmarks.md', 'handbook/intro.md'])
  assert.equal(result.omissions.length, 2)
  assert.ok(result.omissions.every((entry) => entry.reason === 'pasta de avaliação'))
  for (const folder of ['docs/Evals/results', 'docs/benchmarks']) {
    assert.throws(() => parseConfig({ ...config, folders: [folder] }))
    const qa = qaRoot(folder.split('/').at(-1) ?? 'target')
    await assert.rejects(previewPreparation(qa, join(original, folder), 'config.json'), /avaliação/)
  }
})

test('the read budget also pays for binary and undecodable files before the next file', async (t) => {
  const { original, save } = fixture(t)
  save('a.txt', 'a\0')
  writeFileSync(join(original, 'b.md'), Buffer.from([0xff]))
  save('c.txt', 'ok')
  const files = await discover(original, ['.'])
  const load = (limit: number) => readSources(original, files, parseConfig(config), limit)
  const short = await load(4)
  assert.equal(short.omissions.length, 2)
  assert.equal(short.sources.length, 0)
  assert.match(short.blockers.join(), /Volume/)
  const exact = await load(5)
  assert.deepEqual(exact.blockers, [])
  assert.deepEqual(
    exact.sources.map(({ path }) => path),
    ['c.txt'],
  )
})

test('blank lines count toward the raw batch limit and the copy passes the core preview', async (t) => {
  const { original, save, qaRoot } = fixture(t)
  for (let index = 0; index < 17; index += 1)
    save(`docs/area${index}.md`, `Texto ${index}`.padEnd(250 * 1024, '\n'))
  const qa = qaRoot('qa')
  const { token, sources, outsideSample } = await previewPreparation(qa, original, 'config.json')
  assert.equal(sources.length, 16)
  assert.equal(outsideSample.length, 1)
  assert.ok(token)
  const result = await applyPreparation(qa, original, 'config.json', token)
  assert.ok(result.knowledgeToken)
  assert.deepEqual(readdirSync(qa).sort(), [basename(result.folder), 'config.json'])
})

test('a token shows its authorization and cannot be replayed in another QA root', async (t) => {
  const { original, save, qaRoot } = fixture(t)
  save('docs/prazo.md', 'Prazo de 7 dias')
  const [first, second] = [
    qaRoot('first', { folders: ['docs'] }),
    qaRoot('second', { folders: ['docs'] }),
  ]
  const proposal = await previewPreparation(first, original, 'config.json')
  assert.deepEqual(proposal.authorization.folders, ['docs'])
  assert.equal(proposal.authorization.component, 'web')
  assert.equal(proposal.authorization.revision, 'r3')
  assert.ok(proposal.token && proposal.destination)
  assert.equal(basename(dirname(proposal.destination)), 'first')
  await assert.rejects(
    applyPreparation(second, original, 'config.json', proposal.token),
    /alterada/,
  )
  assert.deepEqual(readdirSync(second), ['config.json'])
})

test('a rejected copy leaves neither the final folder nor its temporary files', (t) => {
  const { base } = fixture(t)
  const folder = join(base, 'acervo-x')
  const reject = () => {
    throw new Error('rejected')
  }
  assert.throws(() => publish(folder, [['inputs/docs/a.md', 'A']], reject), /^Error: rejected$/)
  assert.deepEqual(readdirSync(base), ['original'])
})

test('cleanup keeps a file that it did not create', (t) => {
  const { base } = fixture(t)
  const folder = join(base, 'acervo-x')
  let foreign = ''
  const interfere = (staging: string) => {
    foreign = join(staging, 'foreign.txt')
    writeFileSync(foreign, 'keep')
    throw new Error('rejected')
  }
  assert.throws(() => publish(folder, [['a.md', 'A']], interfere), /pasta temporária/)
  assert.equal(readFileSync(foreign, 'utf8'), 'keep')
  assert.equal(existsSync(folder), false)
})

test('discovery stops at the first excess and accepts the exact limit in order', async (t) => {
  const { original, save } = fixture(t)
  for (const name of ['c', 'a', 'd', 'b']) save(name + '.md', name)
  const complete = await discover(original, ['.'], { entries: 4, files: 4 })
  assert.deepEqual(complete.files, ['a.md', 'b.md', 'c.md', 'd.md'])
  assert.deepEqual(complete.blockers, [])
  const entries = await discover(original, ['.'], { entries: 3, files: 4 })
  assert.equal(entries.blockers.length, 1)
  assert.deepEqual(entries.files, [])
  const files = await discover(original, ['.'], { entries: 4, files: 2 })
  assert.equal(files.blockers.length, 1)
  assert.deepEqual(files.files, ['a.md', 'b.md', 'c.md'])
})

test('omissions keep the full count and the first 20 sorted examples', async (t) => {
  const { original, save, qaRoot } = fixture(t)
  save('docs/a.md', 'Texto')
  const names = Array.from({ length: 25 }, (_, index) => `docs/image${index}.png`)
  for (const name of names) save(name, 'x')
  const { omissions } = await previewPreparation(qaRoot('qa'), original, 'config.json')
  assert.deepEqual(omissions, [
    { reason: 'formato não suportado', count: 25, paths: names.sort().slice(0, 20) },
  ])
})

test('an explicit grant cannot open hidden or generated folders', async (t) => {
  const { original, save, qaRoot } = fixture(t)
  const folders = ['node_modules', 'src/Dist/app', '.github', 'docs/.cache']
  for (const [index, folder] of folders.entries()) {
    save(folder + '/a.md', 'Texto')
    const qa = qaRoot('qa' + index, { folders: [folder] })
    await assert.rejects(previewPreparation(qa, original, 'config.json'), /não pode ser autorizada/)
  }
})

test('manuals and code expose product map signals with their locations', async (t) => {
  const { original, save, qaRoot } = fixture(t)
  save('docs/refund.md', '# Refunds\n\nGET /refunds\n')
  save('docs/notes.txt', 'Refunds take 7 days\n')
  save('src/refund.py', '@app.post("/refunds")\ndef create():\n    pass\n')
  save('src/refund.ts', "app.get('/refunds', list)\nexport const page = { path: '/refund' }\n")
  save('tests/refund.test.ts', "test('refund in time', run)\n")
  const { sources, signals } = await previewPreparation(qaRoot('qa'), original, 'config.json')
  assert.equal(sources.length, 5)
  assert.equal(signals.operations.count, 3)
  assert.deepEqual(
    signals.operations.examples.map(({ text, path, line }) => `${path}:${line} ${text}`).sort(),
    [
      'docs/refund.md:3 GET /refunds',
      'src/refund.py:1 POST /refunds',
      'src/refund.ts:1 GET /refunds',
    ],
  )
  assert.deepEqual(signals.routes.examples, [{ text: '/refund', path: 'src/refund.ts', line: 2 }])
  assert.equal(signals.tests.examples[0]?.text, 'refund in time')
  assert.equal(signals.documents.examples[0]?.text, 'Refunds')
})
