import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test, { type TestContext } from 'node:test'

import { connect } from '../../src/cli/assist-tools.js'
import { read, save } from '../../src/core/store.js'
import type { RunState } from '../../src/core/types.js'

const files = [
  'rules.md',
  'docs/order.md',
  'observed.txt',
  'logic.ts',
  'five.md',
  'six.md',
  'seven.md',
]
const mission = {
  mode: 'ticket',
  environment: 'lab',
  authorized: true,
  url: 'http://localhost:4040/',
  prompt: 'Check totals',
  documents: ['rules.md', 'docs\\order.md', 'observed.txt'],
  sources: [...files.slice(3), 'missing.md', '.env', 'mission.json', '.qa/state.json', 'token.txt'],
}

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-batch-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'docs'))
  save(join(root, 'mission.json'), mission)
  for (const path of files) writeFileSync(join(root, path), 'SAMPLE ' + path)
  writeFileSync(join(root, 'docs/order.md'), 'Tax\r\nRounded to cents\n')
  writeFileSync(join(root, 'observed.txt'), 'password: "sensitive value"\nTotal: 42')
  writeFileSync(join(root, 'logic.ts'), 'const label = "café"\n// Bearer PRIVATE_VALUE')
  return root
}

function state(root: string) {
  return read<RunState>(join(root, '.qa/state.json'))
}

test('one MCP batch returns four exact individual excerpts in requested order and charges each document', async (t) => {
  const root = setup(t)
  const paths = ['observed.txt', 'rules.md', 'logic.ts', 'docs/order.md']
  const messages = [
    { id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
    { method: 'notifications/initialized' },
    {
      id: 1,
      method: 'tools/call',
      params: {
        name: 'read',
        arguments: {
          file: paths[0],
          also: ['rules.md', 'logic.ts', 'docs\\order.md'],
        },
      },
    },
  ]
  const child = spawnSync(
    process.execPath,
    [resolve('dist/cli.js'), '--root', root, 'assist', '--stdio'],
    {
      encoding: 'utf8',
      input: messages.map((entry) => JSON.stringify({ jsonrpc: '2.0', ...entry }) + '\n').join(''),
    },
  )
  assert.equal(child.status, 0, child.stderr)
  const response = JSON.parse(child.stdout.trimEnd().split('\n')[1]!) as {
    result: { isError?: boolean; content: { text: string }[] }
  }
  assert.equal(response.result.isError, undefined)
  const batch: unknown = JSON.parse(response.result.content[0]!.text)
  assert.doesNotMatch(child.stdout, /PRIVATE_VALUE|sensitive value/)
  const recorded = state(root)
  assert.equal(recorded.contextCalls, 4)
  assert.equal(recorded.events.length, 1)
  assert.equal(recorded.events[0]?.status, 'ok')
  assert.deepEqual(recorded.events[0]?.usage, { tool: 'read', channel: 'mcp', reused: false })
  assert.doesNotMatch(
    readFileSync(join(root, '.qa/attempts.jsonl'), 'utf8'),
    /order.md|SAMPLE|logic.ts/,
  )
  const { invoke } = await connect(root, ['--stdio'])
  const individual = []
  for (const file of paths) {
    const response = await invoke('read', { file })
    individual.push({ file, text: response.content[0]!.text })
  }
  assert.deepEqual(batch, individual)
  assert.equal(individual[0]!.text, '1 password: [REDACTED]\n2 Total: 42')
  assert.equal(individual[3]!.text, '1 Tax\n2 Rounded to cents\n3 ')
})

test('the catalogue supports one to five extra paths without changing single reads', async (t) => {
  const root = setup(t)
  const { tools, invoke } = await connect(root, ['--stdio'])
  const schema = tools.find((tool) => tool.name === 'read')!.inputSchema
  assert.deepEqual(schema.required, ['file'])
  assert.deepEqual(schema.properties.also, {
    type: 'array',
    items: { type: 'string', minLength: 1 },
    minItems: 1,
    maxItems: 5,
    uniqueItems: true,
  })
  assert.equal(schema.additionalProperties, false)
  assert.deepEqual(schema.not, { required: ['line', 'also'] })
  const full = await invoke('read', { file: files[0], also: files.slice(1, 6) })
  assert.deepEqual(
    (JSON.parse(full.content[0]!.text) as { file: string }[]).map((entry) => entry.file),
    files.slice(0, 6),
  )
  const later = await invoke('read', { file: 'docs/order.md', line: 2 })
  assert.equal(later.content[0]!.text, '2 Rounded to cents\n3 ')
  const recorded = state(root)
  assert.equal(recorded.contextCalls, 7)
  assert.equal(recorded.events.length, 2)
  assert.equal(recorded.events[1]!.usage?.reused, true)
})

test('reject invalid batches as one generic error without returning text or logging paths', async (t) => {
  const root = setup(t)
  const file = 'rules.md'
  const also = ['logic.ts']
  const sensitive = 'Bearer PRIVATE_VALUE.md'
  save(join(root, 'mission.json'), { ...mission, sources: [...mission.sources, sensitive] })
  for (const path of ['outside.md', '.env', 'token.txt', sensitive])
    writeFileSync(join(root, path), 'SHOULD NOT APPEAR')
  const { invoke } = await connect(root, ['--stdio'])
  const invalid = [
    { also },
    { file: null, also },
    { file, also, line: 1 },
    { file, also, extra: 42 },
    { file, also: [] },
    { file, also: null },
    { file, also: 'logic.ts' },
    { file, also: files.slice(1) },
    { file, also: ['docs/order.md', 'docs\\order.md'] },
    { file: 'docs/order.md', also: ['docs\\order.md'] },
    ...[
      file,
      '',
      ' ',
      42,
      false,
      {},
      ['logic.ts'],
      '../outside.md',
      'outside.md',
      '.env',
      'token.txt',
      sensitive,
      'mission.json',
      '.qa/state.json',
      'missing.md',
      join(root, 'logic.ts'),
    ].map((path) => ({ file, also: [path] })),
  ]
  const messages = new Set<string>()
  for (const args of invalid) {
    const result = await invoke('read', args)
    assert.ok('isError' in result && result.isError)
    assert.equal(result.content.length, 1)
    messages.add(result.content[0]!.text)
  }
  assert.equal(messages.size, 1)
  const attempts = readFileSync(join(root, '.qa/attempts.jsonl'), 'utf8')
  assert.doesNotMatch(
    [...messages, attempts].join('\n'),
    /SAMPLE|SHOULD NOT APPEAR|PRIVATE_VALUE|\.env|\.md|\.json|\.txt/,
  )
  const recorded = state(root)
  assert.equal(recorded.contextCalls, 0)
  assert.equal(recorded.events.length, invalid.length)
  assert.ok(recorded.events.every((event) => event.status === 'error' && event.command === 'read'))
  const valid = await invoke('read', { file, also })
  assert.match(valid.content[0]!.text, /SAMPLE rules.md/)
  assert.equal(state(root).contextCalls, 2)
})

test('reject an oversized numbered excerpt rather than silently truncate a batch', async (t) => {
  const root = setup(t)
  const { invoke } = await connect(root, ['--stdio'])
  const file = 'rules.md'
  const paths = { file, also: ['observed.txt'] }
  const original = Array.from({ length: 120 }, () => 'x').join('\n')
  const long = 'a '.repeat(5999)
  writeFileSync(join(root, file), original)
  writeFileSync(join(root, 'observed.txt'), long)
  const accepted = await invoke('read', paths)
  const content = JSON.parse(accepted.content[0]!.text) as { text: string }[]
  assert.equal(content[0]!.text.split('\n').length, 120)
  assert.equal(content[1]!.text, '1 ' + long)
  assert.equal(content[1]!.text.length, 12000)
  writeFileSync(join(root, 'observed.txt'), long + 'x')
  const overflow = await invoke('read', paths)
  assert.ok('isError' in overflow && overflow.isError)
  writeFileSync(join(root, 'observed.txt'), 'ok')
  writeFileSync(join(root, file), original + '\nexception')
  const clipped = await invoke('read', paths)
  assert.deepEqual(clipped, overflow)
  assert.match(clipped.content[0]!.text, /120 lines.*12000 characters/)
  assert.equal(state(root).contextCalls, 2)
  const continued = await invoke('read', { file, line: 121 })
  assert.equal(continued.content[0]!.text, '121 exception')
})

test('a linked directory, binary file or excessive byte count fails the whole batch', async (t) => {
  const root = setup(t)
  const outside = mkdtempSync(join(tmpdir(), 'qa-unlisted-'))
  t.after(() => rmSync(outside, { recursive: true, force: true }))
  writeFileSync(join(outside, 'note.md'), 'UNLISTED')
  symlinkSync(outside, join(root, 'linked'), 'junction')
  save(join(root, 'mission.json'), {
    ...mission,
    documents: [...mission.documents, 'linked/note.md'],
  })
  const { invoke } = await connect(root, ['--stdio'])
  const denied = await invoke('read', { file: 'rules.md', also: ['linked/note.md'] })
  assert.ok('isError' in denied && denied.isError)
  assert.doesNotMatch(denied.content[0]!.text, /UNLISTED|SAMPLE|linked|note\.md/)
  for (const invalid of [Buffer.from([0]), Buffer.from([0xff]), Buffer.alloc(256 * 1024 + 1, 32)]) {
    writeFileSync(join(root, 'rules.md'), invalid)
    assert.deepEqual(await invoke('read', { file: 'rules.md', also: ['logic.ts'] }), denied)
  }
  assert.equal(state(root).contextCalls, 0)
})

test('a reused connection rereads the files and rejects mission and session changes', async (t) => {
  const root = setup(t)
  const { invoke } = await connect(root, ['--stdio'])
  const args = { file: 'rules.md', also: ['observed.txt'] }
  const target = join(root, 'observed.txt')
  writeFileSync(target, 'before')
  const first = await invoke('read', args)
  assert.match(first.content[0]!.text, /before/)
  writeFileSync(target, 'second')
  const next = await invoke('read', args)
  assert.match(next.content[0]!.text, /second/)
  assert.doesNotMatch(next.content[0]!.text, /before/)
  const previous = state(root)
  save(join(root, 'mission.json'), { ...mission, authorized: false })
  const denied = await invoke('read', args)
  assert.ok('isError' in denied && denied.isError)
  assert.deepEqual(state(root), previous)
  save(join(root, 'mission.json'), mission)
  const other = { ...previous, id: previous.id + '-other' }
  save(join(root, '.qa/state.json'), other)
  const changed = await invoke('read', args)
  assert.deepEqual(changed, denied)
  assert.deepEqual(state(root), other)
  assert.doesNotMatch(changed.content[0]!.text, /SAMPLE|second/)
  assert.equal(
    readFileSync(join(root, '.qa/attempts.jsonl'), 'utf8').trimEnd().split('\n').length,
    2,
  )
})
