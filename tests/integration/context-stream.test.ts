import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { Writable } from 'node:stream'
import test, { type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { main } from '../../src/cli.js'
import { streamContext } from '../../src/cli/context-stream.js'
import { runWorkspaceCommand } from '../../src/cli/workspace.js'
import { read } from '../../src/core/store.js'
import type { RunState } from '../../src/core/types.js'

interface BatchResponse {
  files: { path: string; hits: { line: number; text: string }[] }[]
}

const request = (file: string) => JSON.stringify({ batch: file }) + '\n'

function mission(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-stream-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writeFileSync(
    join(root, 'mission.json'),
    JSON.stringify({
      mode: 'explore',
      url: 'http://localhost:4010/',
      prompt: 'Inspect',
      environment: 'lab',
      authorized: true,
      documents: ['manual.md'],
      sources: ['valor.js', 'valor.test.js'],
    }),
  )
  for (const n of ['manual.md', 'valor.js', 'valor.test.js']) writeFileSync(join(root, n), n)
  writeFileSync(join(root, 'terms.json'), JSON.stringify({ terms: ['valor'] }))
  return root
}

/** The response line that the one-shot command corresponds to, for success or failure. */
async function oneShotLine(root: string, file: string) {
  try {
    return JSON.stringify(await main<unknown>(root, ['context', '--batch', file]))
  } catch (error) {
    assert.ok(error instanceof Error)
    return JSON.stringify({ error: error.message })
  }
}

function collector() {
  const written: Buffer[] = []
  const output = new Writable({
    write(chunk: Buffer, _encoding, done) {
      written.push(chunk)
      done()
    },
  })
  const lines = () => Buffer.concat(written).toString('utf8').split('\n').slice(0, -1)
  return { output, lines }
}

function hits(line: string | undefined) {
  assert.ok(line)
  const { files } = JSON.parse(line) as BatchResponse
  return files.flatMap((file) => file.hits.map((hit) => `${file.path}:${hit.line}:${hit.text}`))
}

function attempts(root: string) {
  return readFileSync(join(root, '.qa/attempts.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as { command: string; status: string })
}

const summary = (root: string) =>
  attempts(root).map(({ command, status }) => `${command}:${status}`)

const state = (root: string) => read<RunState>(join(root, '.qa/state.json'))

const locks = (root: string) => readdirSync(join(root, '.qa')).filter((n) => n.startsWith('lock'))

test('streamed responses and accounting match the one-shot command', async (t) => {
  const streamed = mission(t)
  const oneShot = mission(t)
  const files = ['terms.json', 'missing.json', 'terms.json']
  const expected: string[] = []
  for (const file of files) expected.push(await oneShotLine(oneShot, file))
  const { output, lines } = collector()
  async function* input() {
    yield Buffer.from(files.map(request).join('') + 'not a request\n')
  }

  assert.equal(await streamContext(streamed, input(), output), false)

  assert.deepEqual(lines(), [...expected, '{"error":"Invalid batch request"}'])
  assert.deepEqual(summary(streamed), ['context:ok', 'context:error', 'context:ok'])
  assert.deepEqual(summary(streamed), summary(oneShot))
  assert.equal(state(streamed).contextCalls, state(oneShot).contextCalls)
  assert.deepEqual(state(streamed).events, attempts(streamed))
  assert.deepEqual(locks(streamed), [])
})

test('every request reads the current terms, sources and session again', async (t) => {
  const root = mission(t)
  const { output, lines } = collector()
  async function* input() {
    yield Buffer.from(request('terms.json'))
    assert.equal(lines().length, 1)
    writeFileSync(join(root, 'valor.js'), 'valor.js\nvalor fresh')
    yield Buffer.from(request('terms.json'))
    assert.equal(lines().length, 2)
    writeFileSync(join(root, 'terms.json'), JSON.stringify({ terms: ['fresh'] }))
    const session = { ...state(root), contextCalls: 40 }
    writeFileSync(join(root, '.qa/state.json'), JSON.stringify(session))
    yield Buffer.from(request('terms.json'))
  }

  assert.equal(await streamContext(root, input(), output), true)

  const [first, second, third] = lines()
  assert.deepEqual(hits(first), ['valor.js:1:valor.js', 'valor.test.js:1:valor.test.js'])
  assert.deepEqual(hits(second), [
    'valor.js:1:valor.js',
    'valor.js:2:valor fresh',
    'valor.test.js:1:valor.test.js',
  ])
  assert.deepEqual(hits(third), ['valor.js:2:valor fresh'])
  assert.equal(state(root).contextCalls, 41)
})

test('a changed mission fails like the one-shot command without a stale result', async (t) => {
  const root = mission(t)
  const file = join(root, 'mission.json')
  const original = readFileSync(file, 'utf8')
  const expected: string[] = []
  const { output, lines } = collector()
  async function* input() {
    yield Buffer.from(request('terms.json'))
    writeFileSync(file, JSON.stringify({ ...read<object>(file), authorized: false }))
    expected.push(await oneShotLine(root, 'terms.json'))
    yield Buffer.from(request('terms.json'))
    writeFileSync(file, original)
    expected.push(await oneShotLine(root, 'terms.json'))
    yield Buffer.from(request('terms.json'))
  }

  assert.equal(await streamContext(root, input(), output), false)

  const [first, refused, restored] = lines()
  assert.equal(lines().length, 3)
  assert.ok(hits(first).length)
  assert.deepEqual([refused, restored], expected)
  assert.ok(Object.hasOwn(JSON.parse(refused ?? '{}') as object, 'error'))
  assert.equal(restored, first)
})

test('malformed session JSON never enters the response stream and recovery is possible', async (t) => {
  const root = mission(t)
  const { output, lines } = collector()
  async function* input() {
    yield Buffer.from(request('terms.json'))
    for (const file of ['mission.json', '.qa/state.json']) {
      const path = join(root, file)
      const contents = readFileSync(path)
      writeFileSync(path, 'private-marker')
      yield Buffer.from(request('terms.json'))
      writeFileSync(path, contents)
      yield Buffer.from(request('terms.json'))
    }
  }
  const baseline = output.listenerCount('error')
  assert.equal(await streamContext(root, input(), output), false)
  const [first, badMission, second, badState, third] = lines()
  assert.ok(hits(first).length)
  assert.equal(first, second)
  assert.equal(first, third)
  assert.equal(badMission, '{"error":"Batch request failed"}')
  assert.equal(badState, badMission)
  assert.equal(output.listenerCount('error'), baseline)
})

test('inline terms use the same policy, lock, validation and accounting as local batches', async (t) => {
  const root = mission(t)
  const { output, lines } = collector()
  const inline = (batch: unknown) => Buffer.from(JSON.stringify({ batch }) + '\n')
  async function* input() {
    yield Buffer.from(request('terms.json'))
    yield inline({ terms: ['valor'] })
    yield inline({ terms: ['valor', 'valor'] })
    yield inline({ terms: ['valor'], extra: true })
    yield inline({ terms: ['manual'] })
    writeFileSync(join(root, '.qa/lock'), JSON.stringify({ pid: process.pid, token: 'held' }))
    yield inline({ terms: ['valor'] })
    rmSync(join(root, '.qa/lock'))
    const file = join(root, 'mission.json')
    writeFileSync(file, JSON.stringify({ ...read<object>(file), authorized: false }))
    yield inline({ terms: ['valor'] })
  }
  assert.equal(await streamContext(root, input(), output), false)
  const [fromFile, direct, duplicate, extra, changed, busy, revoked] = lines()
  assert.equal(fromFile, direct)
  assert.ok(hits(direct).length)
  assert.equal(duplicate, '{"error":"invalid-source-batch"}')
  assert.equal(extra, duplicate)
  assert.deepEqual(hits(changed), ['manual.md:1:manual.md'])
  assert.equal(busy, '{"error":"Session busy"}')
  assert.ok(Object.hasOwn(JSON.parse(revoked ?? '{}') as object, 'error'))
  assert.equal(state(root).contextCalls, 5)
})

test('unrelated commands never accept inline batch objects', async (t) => {
  const root = mission(t)
  for (const [command, argument] of [
    ['status', '--batch'],
    ['context', 'query'],
  ] as const) {
    await assert.rejects(
      runWorkspaceCommand(root, command, argument, { terms: ['valor'] }),
      /Invalid batch request/,
    )
  }
})

test('paths outside the workspace fail alone and later requests still work', async (t) => {
  const root = mission(t)
  const files = ['../file.json', '.qa/state.json', 'terms.json']
  const expected: string[] = []
  for (const file of files) expected.push(await oneShotLine(root, file))
  const { output, lines } = collector()
  async function* input() {
    for (const file of files) yield Buffer.from(request(file))
  }

  assert.equal(await streamContext(root, input(), output), false)

  assert.deepEqual(lines(), expected)
  const refusal = JSON.stringify({ error: 'Expected a local batch JSON file' })
  assert.deepEqual(lines().slice(0, 2), [refusal, refusal])
  assert.ok(hits(lines()[2]).length)
})

test('a valid request works after an oversized line', async (t) => {
  const root = mission(t)
  const expected = await oneShotLine(root, 'terms.json')
  const { output, lines } = collector()
  async function* input() {
    yield Buffer.from('x'.repeat(5000) + '\n' + request('terms.json'))
  }

  assert.equal(await streamContext(root, input(), output), false)

  assert.deepEqual(lines(), ['{"error":"Batch request too long"}', expected])
})

function streamProcess(t: TestContext, root: string, args = ['context', '--batch', '--stdin']) {
  const cli = fileURLToPath(new URL('../../src/cli.mjs', import.meta.url))
  const child = spawn(process.execPath, [cli, '--root', root, ...args], {
    timeout: 20_000,
  })
  t.after(() => {
    if (child.exitCode === null && child.signalCode === null) child.kill()
  })
  child.stderr.resume()
  const reader = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const closed = once(child, 'close')
  const next = async () => {
    const line = await reader.next()
    return line.done ? undefined : line.value
  }
  return { child, next, closed }
}

const bounded = { timeout: 30_000 }

test('stream-only commands reject incomplete or extra arguments in one-shot calls', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qa-empty-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const name of ['sources', 'experiments']) {
    await assert.rejects(main(root, [name]), /requires the CLI/)
    await assert.rejects(main(root, [name, '--stdin', 'extra']), /requires the CLI/)
  }
  assert.deepEqual(readdirSync(root), [])
})

test('mixed stream keeps the declared intent, references and attempt order', bounded, async (t) => {
  const root = mission(t)
  const { child, next, closed } = streamProcess(t, root, ['sources', '--stdin'])
  const lookup = { terms: ['valor', 'manual'] }
  const expected = await runWorkspaceCommand(mission(t), 'context', '--batch', lookup)
  child.stdin.write('{"file":"manual.md"}\n')
  assert.equal(await next(), JSON.stringify('1 manual.md'))
  writeFileSync(join(root, 'manual.md'), 'manual.md')
  child.stdin.write(JSON.stringify(lookup) + '\n')
  assert.deepEqual(JSON.parse((await next())!), expected)
  child.stdin.write('{"query":"valor"}\n')
  assert.ok(Object.hasOwn(JSON.parse((await next())!) as object, 'excerpts'))
  writeFileSync(join(root, 'manual.md'), 'new\nsecond')
  child.stdin.end('{"file":"manual.md","line":2}')
  assert.equal(await next(), JSON.stringify('2 second'))
  assert.deepEqual(await closed, [0, null])
  assert.deepEqual(summary(root), ['read:ok', 'context:ok', 'context:ok', 'read:ok'])
  assert.equal(state(root).contextCalls, 4)
})

test('mixed stream rejects ambiguity, invalid input and unavailable paths without echoing', async (t) => {
  const root = mission(t)
  const { output, lines } = collector()
  const requests = [
    null,
    {},
    { query: ' ' },
    { query: '--batch' },
    { query: 'x', terms: ['x'] },
    { file: 'manual.md', line: 0 },
    { file: 'manual.md', line: null },
    { file: 'manual.md', line: 1.2 },
    { file: 'manual.md', extra: 1 },
    { file: 'private.txt' },
    { terms: [] },
    { terms: 'x' },
    { batch: { terms: ['x'] } },
    { run: 'x' },
    { file: 'manual.md' },
  ]
  const input = Buffer.from(requests.map((x) => JSON.stringify(x)).join('\n'))
  assert.equal(
    await streamContext(
      root,
      (async function* () {
        yield input
      })(),
      output,
      'sources',
    ),
    false,
  )
  assert.equal(lines().length, requests.length)
  for (const line of lines().slice(0, -1)) {
    assert.match(line, /^\{"error":/)
    assert.doesNotMatch(line, /private|manual\.md/)
  }
  assert.equal(lines().at(-1), JSON.stringify('1 manual.md'))
})

test(
  'mixed transport stays bound to one workspace session even if its folder is replaced',
  bounded,
  async (t) => {
    const root = mission(t)
    const { child, next, closed } = streamProcess(t, root, ['sources', '--stdin'])
    child.stdin.write('{"file":"manual.md"}\n')
    assert.equal(await next(), JSON.stringify('1 manual.md'))
    const other = mission(t)
    await main(other, ['read', 'manual.md'])
    writeFileSync(join(root, '.qa/state.json'), JSON.stringify(state(other)))
    writeFileSync(join(root, 'manual.md'), 'must not appear')
    child.stdin.end('{"file":"manual.md"}\n')
    assert.equal(await next(), '{"error":"Batch request failed"}')
    assert.deepEqual(await closed, [1, null])
    assert.deepEqual(summary(root), ['read:ok', 'read:error'])
  },
)

test('the process answers before end of input and exits cleanly', bounded, async (t) => {
  const root = mission(t)
  const expected = await oneShotLine(root, 'terms.json')
  const { child, next, closed } = streamProcess(t, root)

  child.stdin.write(request('terms.json'))
  assert.equal(await next(), expected)
  child.stdin.write(request('terms.json'))
  assert.equal(await next(), expected)
  child.stdin.end()

  assert.equal(await next(), undefined)
  assert.deepEqual(await closed, [0, null])
  assert.deepEqual(locks(root), [])
})

test('the process exits with 1 after a bad line and answers the next', bounded, async (t) => {
  const root = mission(t)
  const expected = await oneShotLine(root, 'terms.json')
  const { child, next, closed } = streamProcess(t, root)

  child.stdin.write('not a request\n')
  assert.equal(await next(), '{"error":"Invalid batch request"}')
  child.stdin.end(request('terms.json').trimEnd())
  assert.equal(await next(), expected)

  assert.equal(await next(), undefined)
  assert.deepEqual(await closed, [1, null])
  assert.deepEqual(locks(root), [])
})

test('the process exits at the request limit while its input is open', bounded, async (t) => {
  const { child, next, closed } = streamProcess(t, mission(t))

  child.stdin.write('\n'.repeat(1001))
  for (let answered = 0; answered < 1000; answered++)
    assert.equal(await next(), '{"error":"Invalid batch request"}')
  assert.equal(await next(), '{"error":"Batch request limit reached"}')

  assert.equal(await next(), undefined)
  assert.deepEqual(await closed, [1, null])
})

test('a batch lookup loads neither investigation modules nor tools', async (t) => {
  const root = mission(t)
  const child = `
  import {registerHooks} from 'node:module'
  const loaded=[]
  registerHooks({load(url,context,nextLoad){loaded.push(url);return nextLoad(url,context)}})
  const {main}=await import('${new URL('../../dist/cli.js', import.meta.url).href}')
  const result=await main(process.argv[1],['context','--batch','terms.json'])
  console.log(JSON.stringify({result,loaded}))
 `
  const { stdout } = await promisify(execFile)(
    process.execPath,
    ['--input-type=module', '-e', child, root],
    { timeout: 20_000 },
  )
  const { result, loaded } = JSON.parse(stdout) as {
    result: { complete: boolean }
    loaded: string[]
  }
  assert.equal(result.complete, true)
  assert.ok(loaded.some((url) => url.includes('/dist/context/source-batch.js')))
  assert.deepEqual(
    loaded.filter((url) => url.includes('/dist/modules/') || url.includes('/dist/tools/')),
    [],
  )
})

test('the stream flag alone remains a ranked search', async (t) => {
  const root = mission(t)
  const cli = fileURLToPath(new URL('../../src/cli.mjs', import.meta.url))
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [cli, '--root', root, 'context', '--stdin'],
    { timeout: 20_000 },
  )
  assert.ok(Object.hasOwn(JSON.parse(stdout) as object, 'excerpts'))
  await assert.rejects(
    main(root, ['context', '--batch', '--stdin']),
    /Expected a local batch JSON file/,
  )
})
