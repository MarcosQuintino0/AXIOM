import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import type { trails } from '../../scripts/acervo/trails.js'
import { boundedContext, compactContext } from '../../scripts/knowledge-transport.js'
import type { KnowledgeScope } from '../../src/context/knowledge/index.js'
import { lineId } from '../../src/context/knowledge/merge.js'
import { applyPreview, preview, readCollection } from '../../src/context/knowledge/onboarding.js'
import { taskContext } from '../../src/modules/knowledge/task.js'

interface Payload {
  format: string
  notice: string
  primary: ReturnType<typeof compactContext>
  extras: ReturnType<typeof trails>['extras']
  usedChars: number
  maxChars: number
}

const pilots = { continuation: true, definitions: true, reviews: true, terminology: true }
const question = 'checkout closes'
const second = 'Settlement ledger rejects duplicated entries'
const usage = 'Uso: trails QA_ROOT scope.json catalog.json "PERGUNTA"\n'
const failure =
  'Não foi possível consultar as pistas. Confira a pergunta, o escopo, o catálogo e a coleção.\n'
const scope: KnowledgeScope = {
  organization: 'north',
  product: 'store',
  version: '1',
  asOf: '2026-12-26',
  sources: ['manual', 'api', 'notices'],
  blind: false,
}
const inputs = {
  manual: 'Checkout closes through the settlement ledger',
  api: second,
  notices: Array.from({ length: 20 }, (_, index) => `Refund notice ${index}`).join('\n'),
}

function contents(root: string) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .map((entry) => {
      const path = join(entry.parentPath, entry.name)
      return [path, entry.isFile() ? readFileSync(path, 'base64') : ''] as const
    })
    .sort(([left], [right]) => (left < right ? -1 : 1))
}

/** Synchronize real files, so the command reads the same store as in production. */
function collection(context: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'acervo-trails-'))
  context.after(() => rmSync(root, { recursive: true, force: true }))
  const sources = Object.keys(inputs).map((id) => ({
    id,
    component: id,
    revision: 'r1',
    kind: 'document',
    path: `inputs/${id}.md`,
    ...(id === 'api' && { validTo: scope.asOf }),
  }))
  const { organization, product, version } = scope
  const products = [{ organization, product, version, name: 'Store', sources }]
  mkdirSync(join(root, 'inputs'))
  for (const [id, text] of Object.entries(inputs))
    writeFileSync(join(root, `inputs/${id}.md`), text + '\n')
  const save = (name: string, value: unknown) =>
    writeFileSync(join(root, name), JSON.stringify(value))
  save('scope.json', scope)
  save('catalog.json', { products })
  const { token } = preview(root, scope, 'catalog.json')
  assert.ok(token)
  applyPreview(root, scope, 'catalog.json', token)
  return { root, save }
}

/** Run the real entry point and require that it leaves every file under the root unchanged. */
function run(root: string, args: string[]) {
  const before = contents(root)
  const command = ['--import', 'tsx', 'scripts/acervo/index.ts', 'trails', ...args]
  const result = spawnSync(process.execPath, command, {
    encoding: 'utf8',
    timeout: 30000,
    env: { ...process.env, NODE_NO_WARNINGS: '1' },
  })
  assert.ifError(result.error)
  assert.deepEqual(contents(root), before)
  return result
}

function ask(root: string, text = question, scopeFile = 'scope.json') {
  const { status, stdout, stderr } = run(root, [root, scopeFile, 'catalog.json', text])
  assert.deepEqual([status, stderr], [0, ''])
  assert.equal(stdout.indexOf('\n'), stdout.length - 1)
  const payload = JSON.parse(stdout) as Payload
  assert.equal(stdout, JSON.stringify(payload) + '\n')
  return payload
}

test('the command adds a clue from a second document to the unchanged compact context', (t) => {
  const { root } = collection(t)
  const payload = ask(root)
  const { primary, extras } = payload
  assert.deepEqual(Object.keys(payload), [
    'format',
    'notice',
    'primary',
    'extras',
    'usedChars',
    'maxChars',
  ])
  assert.deepEqual([payload.format, payload.maxChars], ['acervo-trails/1', 6000])
  assert.match(payload.notice, /pistas.*sem autoridade.*sem contar este envelope/)
  assert.deepEqual(
    primary.hits.map(({ source }) => source),
    ['manual'],
  )
  assert.deepEqual(
    extras.map(({ source, text, role, anchor }) => ({ source, text, role, anchor })),
    [{ source: 'api', text: second, role: 'clue', anchor: lineId('manual', 1) }],
  )
  const measured = boundedContext(primary).length + JSON.stringify(extras).length
  assert.equal(payload.usedChars, measured)

  const view = readCollection(root, scope, 'catalog.json')
  for (const text of [question, 'refund']) {
    const ordinary = taskContext(view, 'investigate', {
      text,
      limit: 15,
      maxChars: 6000,
      ...pilots,
    })
    const expected: unknown = JSON.parse(JSON.stringify(compactContext(ordinary)))
    const actual = text === question ? payload : ask(root, text)
    assert.deepEqual(actual.primary, expected)
    if (text === 'refund') assert.ok(actual.primary.hits.length > 5)
    assert.ok(actual.usedChars <= actual.maxChars)
  }
})

test('a question without hits returns an explicit empty answer', (t) => {
  const { root } = collection(t)
  const { primary, extras, usedChars } = ask(root, 'warranty')
  assert.deepEqual([primary.hits, extras, usedChars], [[], [], 0])
  assert.ok('nextAction' in primary)
  assert.equal(primary.nextAction, 'no-context')
})

test('grants and validity dates limit the clues and keep their diagnostics', (t) => {
  const { root, save } = collection(t)
  save('narrow.json', { ...scope, sources: ['manual'] })
  const narrow = ask(root, question, 'narrow.json')
  assert.equal(narrow.primary.hits.length, 1)
  assert.deepEqual(narrow.extras, [])
  assert.ok(!JSON.stringify(narrow).includes(second))

  save('later.json', { ...scope, asOf: '2026-12-27' })
  const later = ask(root, question, 'later.json')
  assert.equal(later.primary.hits.length, 1)
  assert.deepEqual(later.extras, [])
  assert.deepEqual(later.primary.gaps, [{ source: 'api', reason: 'outside-validity' }])

  save('wider.json', { ...scope, sources: [...scope.sources, 'private'] })
  const wider = ask(root, question, 'wider.json')
  assert.ok('excluded' in wider.primary)
  assert.deepEqual(wider.primary.excluded, ['private'])
  assert.equal(wider.primary.nextAction, 'review-omissions')
  assert.equal(wider.extras.length, 1)
})

test('blind missions, unusable inputs and wrong arguments fail with a fixed message', (t) => {
  const { root, save } = collection(t)
  const { blind, ...unspecified } = scope
  assert.equal(blind, false)
  save('blind.json', { ...scope, blind: true })
  save('unspecified.json', unspecified)
  save('unknown.json', { ...scope, version: '2' })
  writeFileSync(join(root, 'broken.json'), '{"private-note')
  const files = ['blind.json', 'unspecified.json', 'unknown.json', 'broken.json', 'absent.json']
  const complete = [root, 'scope.json', 'catalog.json', question]
  const cases: [string[], string][] = [
    ...files.map((file): [string[], string] => [
      [root, file, 'catalog.json', 'private-question'],
      failure,
    ]),
    // A blind mission is refused even when no catalog could be read.
    [[root, 'blind.json', 'absent.json', question], failure],
    [[root, 'scope.json', 'catalog.json', ' '], failure],
    [complete.slice(0, 3), usage],
    [[...complete, 'private-extra'], usage],
    [[...complete.slice(0, 3), '--limit'], usage],
  ]
  for (const [args, message] of cases) {
    const { status, stdout, stderr } = run(root, args)
    assert.deepEqual([status, stdout, stderr], [1, '', message], args.slice(1).join(' '))
  }
})
