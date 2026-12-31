import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { Command, CommandResult } from '../../src/modules/axiom/command.js'
import { GitHub } from '../../src/modules/axiom/github.js'

const ok = (value: unknown): CommandResult => ({
  code: 0,
  stdout: Buffer.isBuffer(value) ? value : Buffer.from(JSON.stringify(value)),
  stderr: '',
})
const failed = (stderr: string, code = 1): CommandResult => ({
  code,
  stdout: Buffer.alloc(0),
  stderr,
})

/** Answers by the end of the API path and records every call. */
function github(routes: Record<string, CommandResult>) {
  const calls: { file: string; args: readonly string[] }[] = []
  const command: Command = async (file, args) => {
    calls.push({ file, args })
    const path = String(args.at(-1))
    const key = Object.keys(routes).find((item) => path.includes(item))
    return key ? (routes[key] as CommandResult) : failed('gh: Not Found (HTTP 404)')
  }
  return { api: new GitHub(command), calls }
}
const entry = (over: Record<string, unknown> = {}) => ({
  id: 10,
  run_number: 3,
  head_sha: 'a'.repeat(40),
  head_branch: 'main',
  updated_at: '2026-12-23T10:00:00Z',
  run_started_at: '2026-12-23T09:00:00Z',
  status: 'completed',
  conclusion: 'success',
  display_title: 'Testes',
  ...over,
})

/** A stored zip with the given files. */
function zip(files: [string, string][]) {
  const parts: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const [name, text] of files) {
    const [path, body] = [Buffer.from(name), Buffer.from(text)]
    const local = Buffer.alloc(30)
    local.writeUInt32LE(body.length, 18)
    local.writeUInt16LE(path.length, 26)
    const head = Buffer.alloc(46)
    head.writeUInt32LE(0x02014b50, 0)
    head.writeUInt32LE(body.length, 20)
    head.writeUInt16LE(path.length, 28)
    head.writeUInt32LE(offset, 42)
    parts.push(local, path, body)
    central.push(head, path)
    offset += 30 + path.length + body.length
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, ...central, end])
}
const xml = (body: string) => `<testsuites>${body}</testsuites>`
const passing = xml('<testcase name="a" time="1"/>')
const failing = xml('<testcase name="b"><failure message="x">Expected: 1</failure></testcase>')
const jobs = ok({ jobs: [] })
const artifacts = (...items: unknown[]) => ok({ artifacts: items })
const junit = (id: number, over: Record<string, unknown> = {}) => ({
  id,
  name: 'junit-' + id,
  expired: false,
  ...over,
})

test('only reading calls are made, with a fixed argument list', async () => {
  const { api, calls } = github({
    '/jobs?': jobs,
    '/artifacts?': artifacts(junit(5)),
    '/artifacts/5/zip': ok(zip([['r.xml', passing]])),
    '/logs': ok(Buffer.from('line')),
    '/runs?per_page=10': ok({ workflow_runs: [entry()] }),
  })
  await api.runs('owner/repo')
  await api.detail('owner/repo', 10, true)
  await api.log('owner/repo', 7)
  assert.equal(calls.length, 5)
  for (const { file, args } of calls) {
    assert.equal(file, 'gh')
    assert.equal(args.length, 4)
    assert.deepEqual(args.slice(0, 3), ['api', '--method', 'GET'])
    assert.match(String(args[3]), /^repos\/owner\/repo\/actions\//)
  }
})

test('GitHub words become the pipeline words of the panel', async () => {
  const cases: [string, string | null, string][] = [
    ['completed', 'success', 'success'],
    ['completed', 'failure', 'failed'],
    ['completed', 'timed_out', 'failed'],
    ['completed', 'startup_failure', 'failed'],
    ['completed', 'cancelled', 'canceled'],
    ['completed', 'neutral', 'skipped'],
    ['completed', 'action_required', 'manual'],
    ['completed', 'something_new', 'skipped'],
    ['in_progress', null, 'running'],
    ['queued', null, 'pending'],
    ['waiting', null, 'pending'],
  ]
  const workflow_runs = cases.map(([status, conclusion], index) =>
    entry({ id: index + 1, status, conclusion }),
  )
  const { api } = github({ '/runs?': ok({ workflow_runs }) })
  const { pipelines, gaps } = await api.runs('owner/repo')
  assert.deepEqual(gaps, [])
  assert.deepEqual(
    pipelines.map((run) => run.status),
    cases.map((item) => item[2]),
  )
  assert.equal(pipelines[0]?.url, 'https://github.com/owner/repo/actions/runs/1')
})

test('invalid entries are dropped and token-looking text is hidden', async () => {
  const token = 'ghp_' + 'Z9y8'.repeat(9)
  const invalid = [
    null,
    'x',
    entry({ id: 0 }),
    entry({ id: '1' }),
    entry({ run_number: 1.5 }),
    entry({ head_sha: 'short' }),
    entry({ head_branch: 3 }),
    entry({ updated_at: 'yesterday' }),
    entry({ run_started_at: undefined }),
  ]
  const good = entry({ display_title: 'deploy ' + token, head_branch: 'x/' + token })
  const { api } = github({ '/runs?': ok({ workflow_runs: [...invalid, good] }) })
  const { pipelines } = await api.runs('owner/repo')
  assert.equal(pipelines.length, 1)
  assert.ok(!JSON.stringify(pipelines).includes(token))
})

test('failures to list runs are gaps in Portuguese, never an empty success', async () => {
  const cases: [CommandResult, RegExp][] = [
    [failed('gh: Not Found (HTTP 404)'), /404/],
    [failed('HTTP 401: Bad credentials'), /acesso recusado/],
    [failed('To get started, please run: gh auth login'), /não está conectado/],
    [failed('', -1), /não está instalado/],
    [failed('boom secret-marker'), /falha na consulta/],
    [ok(Buffer.from('<html>')), /resposta não reconhecida/],
    [ok({ message: 'odd' }), /nenhum pipeline/],
  ]
  for (const [answer, expected] of cases) {
    const read = await github({ '/runs?': answer }).api.runs('owner/repo')
    assert.deepEqual(read.pipelines, [])
    assert.match(read.gaps.join(' '), expected)
    assert.doesNotMatch(read.gaps.join(' '), /secret-marker/)
  }
})

test('tests stay undefined, with a reason, when there is no usable report', async () => {
  const cases: [Record<string, CommandResult>, RegExp][] = [
    [{ '/artifacts?': artifacts() }, /junit/],
    [{ '/artifacts?': artifacts(junit(5, { expired: true })) }, /junit/],
    [{ '/artifacts?': artifacts(junit(5, { name: 'coverage' })) }, /junit/],
    [{ '/artifacts?': artifacts(junit(5)) }, /404/],
    [{ '/artifacts?': artifacts(junit(5)), '/zip': ok(Buffer.from('nope')) }, /ilegível/],
    [{ '/artifacts?': ok(Buffer.from('{')) }, /não reconhecida/],
    [
      { '/artifacts?': artifacts(junit(5)), '/zip': ok(zip([['r.xml', '<html/>']])) },
      /não reconhecido/,
    ],
  ]
  for (const [routes, reason] of cases) {
    const detail = await github({ '/jobs?': jobs, ...routes }).api.detail('owner/repo', 1, true)
    assert.equal(detail.tests, undefined)
    assert.match(detail.gap, reason)
  }
  const lost = await github({}).api.detail('owner/repo', 1, true)
  assert.deepEqual([lost.jobs, lost.tests], [[], undefined])
  assert.match(lost.gap, /404/)
  const open = github({ '/jobs?': jobs })
  assert.equal((await open.api.detail('owner/repo', 1, false)).tests, undefined)
  assert.equal(open.calls.length, 1, 'an open run has no report to fetch')
})

test('jobs and steps are read and invalid ones dropped', async () => {
  const step = { name: 'Rodar', status: 'completed', conclusion: 'failure' }
  const data = { id: 1, name: 'Testes', status: 'in_progress', steps: [step, null] }
  const { api } = github({ '/jobs?': ok({ jobs: [data, { id: -1, name: 'x' }, { id: 2 }] }) })
  const { jobs: read } = await api.detail('owner/repo', 1, false)
  assert.equal(read.length, 1)
  assert.deepEqual(read[0]?.steps, [{ name: 'Rodar', status: 'failed' }])
  assert.equal(read[0]?.ended, '')
})

test('the log keeps only the last lines, without stamps, groups or tokens', async () => {
  const token = 'ghp_' + 'Q7w6'.repeat(9)
  const lines = Array.from({ length: 200 }, (_, i) => `2026-12-23T10:00:00.000Z line ${i}`)
  lines.push('2026-12-23T10:00:00.000Z ##[group]Run', '##[endgroup]', 'using ' + token)
  const { api } = github({ '/logs': ok(Buffer.from(lines.join('\n'))) })
  const log = await api.log('owner/repo', 1)
  assert.equal(log.split('\n').length, 60)
  assert.match(log, /^line 141/)
  assert.doesNotMatch(log, /group|2026-12-23T/)
  assert.ok(!log.includes(token))
  await assert.rejects(github({}).api.log('owner/repo', 1), /404/)
})

test('terminal colour codes do not show up in the log', async () => {
  const line = `${String.fromCodePoint(27)}[32m✓${String.fromCodePoint(27)}[0m ok`
  const { api } = github({ '/logs': ok(Buffer.from(line)) })
  assert.equal(await api.log('owner/repo', 1), '✓ ok')
})

test('a private key printed in the log is hidden on every line', async () => {
  const lines = ['-----BEGIN PRIVATE KEY-----', 'c2VjcmV0LWJvZHk', '-----END PRIVATE KEY-----']
  const { api } = github({ '/logs': ok(Buffer.from(lines.join('\n'))) })
  assert.doesNotMatch(await api.log('owner/repo', 1), /c2VjcmV0LWJvZHk/)
})

test('a second junit artifact with failures is not silently ignored', async () => {
  const { api } = github({
    '/jobs?': jobs,
    '/artifacts?': artifacts(junit(5), junit(6)),
    '/artifacts/5/zip': ok(zip([['r.xml', passing]])),
    '/artifacts/6/zip': ok(zip([['r.xml', failing]])),
  })
  const { tests, gap } = await api.detail('owner/repo', 1, true)
  assert.ok(gap !== '' || tests?.some((item) => item.status === 'failed'))
})

test('a second report inside one artifact is not silently ignored', async () => {
  const { api } = github({
    '/jobs?': jobs,
    '/artifacts?': artifacts(junit(5)),
    '/artifacts/5/zip': ok(
      zip([
        ['a.xml', passing],
        ['b.xml', failing],
      ]),
    ),
  })
  const { tests, gap } = await api.detail('owner/repo', 1, true)
  assert.ok(gap !== '' || tests?.some((item) => item.status === 'failed'))
})

test('an artifact without any report says why there are no tests', async () => {
  const { api } = github({
    '/jobs?': jobs,
    '/artifacts?': artifacts(junit(5)),
    '/artifacts/5/zip': ok(zip([['notes.txt', 'x']])),
  })
  const detail = await api.detail('owner/repo', 1, true)
  assert.equal(detail.tests, undefined)
  assert.notEqual(detail.gap, '')
})

test('a workflow retry and report archive retain distinct identities', async () => {
  const { api } = github({
    '/runs?': ok({ workflow_runs: [entry({ run_attempt: 2 })] }),
    '/jobs?': jobs,
    '/artifacts?': artifacts(junit(40), junit(45, { name: 'junit-40' })),
    '/artifacts/40/zip': ok(zip([['sales.xml', failing]])),
    '/artifacts/45/zip': ok(zip([['stock.xml', passing]])),
  })
  const data = await api.runs('owner/repo')
  assert.equal(data.pipelines[0]?.attempt, 2)
  const detail = await api.detail('owner/repo', 10, true)
  assert.deepEqual(
    detail.tests?.map((test) => [test.name, test.artifact]),
    [
      ['b', 40],
      ['a', 45],
    ],
  )
})

test('a workflow retry with only an older JUnit archive supplies no current test result', async () => {
  const { api, calls } = github({
    '/jobs?': jobs,
    '/artifacts?': artifacts(junit(1)),
    '/zip': ok(zip([['old.xml', passing]])),
  })
  const detail = await api.detail('owner/repo', 10, true, 2)
  assert.equal(detail.tests, undefined)
  assert.match(detail.gap, /tentativa de origem dos artefatos é desconhecida/)
  assert.equal(calls.length, 1)
})
