import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'

import { main } from '../../src/cli.js'
import { read, withRun } from '../../src/core/store.js'
import type { RunState } from '../../src/core/types.js'

function mission(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-reads-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writeFileSync(
    join(root, 'mission.json'),
    JSON.stringify({
      mode: 'explore',
      url: 'http://localhost:4010/',
      prompt: 'Inspecionar',
      environment: 'lab',
      authorized: true,
      documents: ['manual.md'],
      sources: ['valor.js', 'valor.test.js'],
    }),
  )
  for (const n of ['manual.md', 'valor.js', 'valor.test.js']) writeFileSync(join(root, n), n)
  return root
}
test('ambiguous quotes cannot expose another value on the same line', async (t) => {
  const root = mission(t)
  writeFileSync(
    join(root, 'manual.md'),
    [
      "{password: 'end\\', token: 'hidden'}",
      "password: 'first''hidden'",
      'password: "first""hidden"',
      'password: "plain", token: "hidden"',
      'next line',
    ].join('\n'),
  )
  assert.equal(
    await main(root, ['read', 'manual.md']),
    [
      '1 {password: [REDACTED]',
      '2 password: [REDACTED]',
      '3 password: [REDACTED]',
      '4 password: [REDACTED], token: [REDACTED]',
      '5 next line',
    ].join('\n'),
  )
})

test('a normalized batch path opens in read and protects escaped quotes', async (t) => {
  const root = mission(t)
  const file = join(root, 'mission.json')
  mkdirSync(join(root, 'docs'))
  writeFileSync(file, JSON.stringify({ ...read<object>(file), documents: ['docs\\config.json'] }))
  writeFileSync(
    join(root, 'docs/config.json'),
    'field\n{"password":"a\\"suffix"}\nsecret = \'a\\\'suffix\'',
  )
  writeFileSync(join(root, 'list.json'), JSON.stringify({ terms: ['field'] }))
  const batch = await main<{ files: { path: string }[] }>(root, ['context', '--batch', 'list.json'])
  const path = batch.files[0]?.path
  assert.equal(path, 'docs/config.json')
  assert.equal(
    await main(root, ['read', path, '1']),
    '1 field\n2 {"password":[REDACTED]\n3 secret = [REDACTED]',
  )
})

test('one literal batch reads only declared files and bypasses ticket and cache', async (t) => {
  const root = mission(t)
  writeFileSync(join(root, 'other.md'), 'manual')
  writeFileSync(join(root, 'terms.json'), JSON.stringify({ terms: ['manual', 'valor', 'absent'] }))
  const previous = process.env.QA_ZOHO_CONFIG
  process.env.QA_ZOHO_CONFIG = join(root, 'missing.json')
  t.after(() => {
    if (previous === undefined) delete process.env.QA_ZOHO_CONFIG
    else process.env.QA_ZOHO_CONFIG = previous
  })
  assert.deepEqual(await main(root, ['context', '--batch', 'terms.json']), {
    complete: true,
    gaps: [],
    files: [
      { path: 'manual.md', kind: 'document', hits: [{ line: 1, text: 'manual.md' }] },
      { path: 'valor.js', kind: 'source', hits: [{ line: 1, text: 'valor.js' }] },
      { path: 'valor.test.js', kind: 'test', hits: [{ line: 1, text: 'valor.test.js' }] },
    ],
  })
  assert.equal(read<RunState>(join(root, '.qa/state.json')).contextCalls, 1)
  assert.ok(!readdirSync(join(root, '.qa')).includes('cache'))
})

test('bad input never falls back to ranked search or quotes JSON fragments', async (t) => {
  const root = mission(t)
  const batch = ['context', '--batch']
  for (const path of ['', '../file.json', '.QA/state.json', 'manual.md']) {
    await assert.rejects(main(root, [...batch, path]), /Expected a local batch JSON file/)
  }
  for (const text of ['private fragment', ' '.repeat(16 * 1024) + '{}']) {
    writeFileSync(join(root, 'bad.json'), text)
    await assert.rejects(main(root, [...batch, 'bad.json']), { message: 'Cannot read batch JSON' })
  }
  await assert.rejects(main(root, [...batch, 'mission.json']), /invalid-source-batch/)
  assert.ok(Object.hasOwn(await main<object>(root, ['context', 'manual', '1000']), 'excerpts'))
})

test('concurrent reads preserve documents and log each command individually', async (t) => {
  const root = mission(t)
  const names = ['manual.md', 'valor.js', 'valor.test.js']
  const results = await Promise.allSettled(names.map((n) => main(root, ['read', n, '1'])))
  assert.deepEqual(
    results.map((t) => t.status),
    names.map(() => 'fulfilled'),
  )
  assert.deepEqual(
    results.map((t) => {
      assert.equal(t.status, 'fulfilled')
      return t.value
    }),
    names.map((n) => '1 ' + n),
  )
  const state = read<RunState & { marker?: string; visits?: number }>(join(root, '.qa/state.json'))
  assert.equal(state.contextCalls, 3)
  const attempts = readFileSync(join(root, '.qa/attempts.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as { command: string; status: string; session: string })
  assert.deepEqual(state.events, attempts)
  assert.equal(attempts.length, 3)
  assert.deepEqual(
    readdirSync(join(root, '.qa')).filter((n) => n.startsWith('lock')),
    [],
  )
})
test('retries only lock acquisition and avoids repeating the action or a concurrent write', async (t) => {
  const root = mission(t)
  let hits = 0
  await withRun(root, 'read', async () => {
    await assert.rejects(
      withRun(root, 'run', () => {
        hits++
      }),
      { code: 'EEXIST' },
    )
  })
  await assert.rejects(
    withRun(root, 'read', () => {
      hits++
      throw Object.assign(Error('falha na ação'), { code: 'EEXIST' })
    }),
    /falha na ação/,
  )
  assert.equal(hits, 1)
  assert.equal(
    read<RunState & { marker?: string; visits?: number }>(join(root, '.qa/state.json')).events
      .length,
    2,
  )
})
test('a read waits for saved state without overwriting the lock holder', async (t) => {
  const root = mission(t)
  const values = await Promise.allSettled([
    withRun(root, 'plan', async ({ state }) => {
      await delay(80)
      Object.assign(state, { marker: 'pronto' })
    }),
    withRun(root, 'read', ({ state }) => ('marker' in state ? state.marker : undefined)),
  ])
  assert.equal(values[1].status, 'fulfilled')
  assert.equal(values[1].value, 'pronto')
  assert.equal(
    read<RunState & { marker?: string; visits?: number }>(join(root, '.qa/state.json')).marker,
    'pronto',
  )
})

test('two reads recover the same orphaned lock without losing updates', async (t) => {
  const root = mission(t)
  mkdirSync(join(root, '.qa'))
  writeFileSync(join(root, '.qa/lock'), JSON.stringify({ pid: 2147483647 }))
  // Both processes see the old owner. The second resumes after the first enters.
  const child = `
  import {withRun} from '${new URL('../../dist/core/store.js', import.meta.url).href}'
  import {existsSync,writeFileSync,unlinkSync} from 'node:fs'
  import {setTimeout as delay} from 'node:timers/promises'
  const id=Number(process.argv[1])
  const kill=process.kill
  let first=true
  process.kill=(pid,sig)=>{
   if(pid!==2147483647)return kill(pid,sig)
   if(first){
    first=false
    writeFileSync('ready'+id,'')
    const deadline=Date.now()+5000
    while(!existsSync('ready'+(1-id))||id===1&&!existsSync('entered')){
     if(Date.now()>deadline)throw Error('barreira expirou')
     Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,5)
    }
   }
   throw Object.assign(Error('órfão'),{code:'ESRCH'})
  }
  await withRun(process.cwd(),'read',async({state})=>{
   writeFileSync('exclusive','',{flag:'wx'})
   writeFileSync('entered','')
   await delay(200)
   state.visits=(state.visits??0)+1
   unlinkSync('exclusive')
  })
 `
  const results = await Promise.allSettled(
    [0, 1].map((id) =>
      promisify(execFile)(process.execPath, ['--input-type=module', '-e', child, String(id)], {
        cwd: root,
        timeout: 12000,
      }),
    ),
  )
  for (const item of results) if (item.status === 'rejected') throw item.reason
  const state = read<RunState & { marker?: string; visits?: number }>(join(root, '.qa/state.json'))
  assert.equal(state.visits, 2)
  const attempts = readFileSync(join(root, '.qa/attempts.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as { command: string; status: string; session: string })
  assert.deepEqual(state.events, attempts)
  assert.deepEqual(
    attempts.map((x) => x.status),
    ['ok', 'ok'],
  )
})
test('waits for an active lock within a limit and preserves its owner', async (t) => {
  const root = mission(t)
  await withRun(root, 'plan', async () => {
    await assert.rejects(
      withRun(root, 'read', () => assert.fail('executou com lock ocupado')),
      { code: 'EEXIST' },
    )
    assert.equal(read<{ pid: number; token: string }>(join(root, '.qa/lock')).pid, process.pid)
  })
  assert.equal(
    read<RunState & { marker?: string; visits?: number }>(join(root, '.qa/state.json')).events
      .length,
    1,
  )
})

test('recovery preserves a successor lock replaced during the ownership check', async (t) => {
  const root = mission(t)
  const lock = join(root, '.qa/lock')
  mkdirSync(join(root, '.qa'))
  writeFileSync(lock, JSON.stringify({ pid: 2147483647 }))
  const successor = { pid: process.pid, token: 'atual' }
  // Simulate another cleaner finishing and two short jobs handing over ownership.
  t.mock.method(process, 'kill', (pid: number) => {
    if (pid === process.pid) return true
    writeFileSync(
      lock,
      JSON.stringify(pid === 2147483647 ? { pid: 2147483646, token: 'intermediario' } : successor),
    )
    throw Object.assign(Error('encerrado'), { code: 'ESRCH' })
  })
  await assert.rejects(
    withRun(root, 'run', () => assert.fail('sobrepôs outro processo')),
    { code: 'EEXIST' },
  )
  assert.ok(['intermediario', 'atual'].includes(read<{ token: string }>(lock).token))
})

test('cleanup distinguishes another command with the same PID by its token', async (t) => {
  const root = mission(t)
  const lock = join(root, '.qa/lock')
  mkdirSync(join(root, '.qa'))
  const original = { pid: 2147483647, token: 'anterior' }
  const successor = { ...original, token: 'seguinte' }
  writeFileSync(lock, JSON.stringify(original))
  t.mock.method(process, 'kill', () => {
    writeFileSync(lock, JSON.stringify(successor))
    throw Object.assign(Error('encerrado'), { code: 'ESRCH' })
  })
  await assert.rejects(
    withRun(root, 'run', () => assert.fail('sobrepôs outro comando')),
    { code: 'EEXIST' },
  )
  assert.deepEqual(read(lock), successor)
})

test('a read recovers the mission when the process exits inside an action', async (t) => {
  const root = mission(t)
  const child = `
  import {withRun} from '${new URL('../../dist/core/store.js', import.meta.url).href}'
  await withRun(process.cwd(),'read',()=>process.exit(17))
 `
  await assert.rejects(
    promisify(execFile)(process.execPath, ['--input-type=module', '-e', child], {
      cwd: root,
      timeout: 10000,
    }),
    { code: 17 },
  )
  assert.ok(read<{ pid: number; token: string }>(join(root, '.qa/lock')).token)
  assert.equal(await main(root, ['read', 'manual.md', '1']), '1 manual.md')
  assert.equal(
    read<RunState & { marker?: string; visits?: number }>(join(root, '.qa/state.json'))
      .contextCalls,
    1,
  )
})
