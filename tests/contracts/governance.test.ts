import assert from 'node:assert/strict'
import test from 'node:test'

import { integrate } from '../../scripts/integrar.js'

const sha = 'a'.repeat(40)
const runs = { Qualidade: 1, 'Qualidade Windows': 2, Other: 3, X: 4 }
const workflowRuns = [
  '1 .github/workflows/ci.yml',
  '2 .github/workflows/windows.yml',
  '3 .github/workflows/other.yml',
  '4 .github/workflows/x.yml',
  '9 .github/workflows/impostor.yml',
]
const from = (run: number) => `https://github.com/o/r/actions/runs/${String(run)}/job/1`
const ok = (workflowName: keyof typeof runs, name: string) => ({
  detailsUrl: from(runs[workflowName]),
  __typename: 'CheckRun',
  workflowName,
  name,
  status: 'COMPLETED',
  conclusion: 'SUCCESS',
})
const linux = ok('Qualidade', 'Aprovação')
const windows = ok('Qualidade Windows', 'Aprovação Windows')
const required = [linux, windows]
const skipped = { ...ok('Qualidade', 'Cobertura'), conclusion: 'SKIPPED' }
const at = (check: object, startedAt: string, change: object = {}) => ({
  ...check,
  startedAt,
  ...change,
})
const pr = {
  number: 12,
  url: 'https://github.com/MarcosQuintino0/QA-inteligence/pull/12',
  headRefName: 'codex/feature/exemplo',
  headRefOid: sha,
  baseRefName: 'develop',
  baseRefOid: 'b'.repeat(40),
  isCrossRepository: false,
  mergeable: 'MERGEABLE',
  isDraft: false,
  state: 'OPEN',
  labels: [{ name: 'pronto-para-integrar' }],
  statusCheckRollup: required,
}

function mock(changes: object = {}, comparison = 'ahead', second: object = {}, files = 'a.md') {
  let views = 0
  const merges: string[][] = []
  function run(...args: string[]) {
    if (args[0] === 'api') {
      if (args[1]?.includes('/actions/workflows/')) return 'success\nfailure'
      if (args[1]?.includes('/actions/runs?')) return workflowRuns.join('\n')
      return args[1]?.includes('/files?') ? files : comparison
    }
    if (args[1] === 'view')
      return JSON.stringify({
        ...pr,
        ...changes,
        ...(views++ ? second : {}),
        ...(merges.length ? { state: 'MERGED' } : {}),
      })
    if (args[1] === 'merge') {
      merges.push(args)
      return ''
    }
    assert.fail(JSON.stringify(args))
  }
  return { run, merges }
}

test('defaults to a dry run and pins the reviewed commit when integrating into develop', () => {
  const { run, merges } = mock()
  integrate(['12', sha], run)
  assert.equal(merges.length, 0)
  integrate(['12', sha, '--integrar'], run)
  assert.deepEqual(merges, [
    [
      'pr',
      'merge',
      '12',
      '--repo',
      'MarcosQuintino0/QA-inteligence',
      '--squash',
      '--match-head-commit',
      sha,
    ],
  ])
})

test('each platform must provide one complete suite and one independent static check', () => {
  for (const job of required) {
    const others = required.filter((item) => item !== job)
    for (const checks of [
      others,
      [...required, job],
      ...[
        { status: 'IN_PROGRESS' },
        { conclusion: 'SKIPPED' },
        { conclusion: 'CANCELLED' },
        { conclusion: 'FAILURE' },
        { workflowName: 'Other' },
        { name: job.name + ' de rascunho' },
      ].map((change) => [...others, { ...job, ...change }]),
    ]) {
      const { run, merges } = mock({ statusCheckRollup: checks })
      assert.throws(() => integrate(['12', sha, '--integrar'], run))
      assert.equal(merges.length, 0)
    }
  }
})

test('accepts jobs dispensed by the plan and only the latest run of each job', () => {
  for (const checks of [
    [...required, skipped, ok('Qualidade', 'Aprovação de rascunho')],
    [...required, { ...ok('Qualidade', 'Testes Linux (matrix)'), conclusion: 'CANCELLED' }],
    [
      at(linux, '2026-01-01T10:00:00Z', { conclusion: 'FAILURE' }),
      at(linux, '2026-01-02T10:00:00Z'),
      windows,
    ],
  ]) {
    const { run, merges } = mock({ statusCheckRollup: checks })
    integrate(['12', sha, '--integrar'], run)
    assert.equal(merges.length, 1)
  }
})

test('rejects another source, main, a draft, pending checks or ambiguous validation', () => {
  for (const change of [
    { baseRefName: 'main' },
    { baseRefOid: 'not-a-sha' },
    { isDraft: 'false' },
    { statusCheckRollup: [...required, { ...skipped, name: {} }] },
    { isDraft: true },
    { labels: [] },
    { labels: [{ name: 'documentation' }] },
    { labels: undefined },
    { state: 'CLOSED' },
    { isCrossRepository: true },
    { headRefName: 'main' },
    { number: 13 },
    { reviewDecision: 'CHANGES_REQUESTED' },
    { mergeable: 'CONFLICTING' },
    { statusCheckRollup: [] },
    { statusCheckRollup: [...required, { ...skipped, conclusion: 'FAILURE' }] },
    { statusCheckRollup: [...required, { ...skipped, status: 'IN_PROGRESS', conclusion: '' }] },
    { statusCheckRollup: [...required, { ...skipped, workflowName: 'Other' }] },
    {
      statusCheckRollup: [...required, { ...skipped, workflowName: 'X', conclusion: 'CANCELLED' }],
    },
    { statusCheckRollup: [linux, { ...windows, conclusion: 'CANCELLED' }] },
    { statusCheckRollup: [...required, { __typename: 'StatusContext', state: 'PENDING' }] },
    {
      statusCheckRollup: [
        at(linux, '2026-01-01T10:00:00Z'),
        at(linux, '2026-01-02T10:00:00Z', { conclusion: 'FAILURE' }),
        windows,
      ],
    },
  ]) {
    const { run, merges } = mock(change)
    assert.throws(() => integrate(['12', sha, '--integrar'], run))
    assert.equal(merges.length, 0)
  }
})

test('refuses while the last complete run of develop is broken, except for the PR that repairs it', () => {
  const history = (answer: (path: string) => string) => {
    const made = mock()
    const run = (...args: string[]) =>
      args[1]?.includes('/actions/workflows/') ? answer(args[1]) : made.run(...args)
    return { run, merges: made.merges }
  }
  for (const [file, answer] of [
    ['ci.yml', 'failure'],
    ['windows.yml', 'timed_out\nsuccess'],
  ] as const) {
    const broken = history((path) => (path.includes(file) ? answer : 'success'))
    assert.throws(() => integrate(['12', sha, '--integrar'], broken.run), /develop falhou/)
    assert.equal(broken.merges.length, 0)
    integrate(['12', sha, '--integrar', '--conserta-develop'], broken.run)
    assert.equal(broken.merges.length, 1)
  }
  const unknown = history(() => {
    throw new Error('HTTP 502')
  })
  assert.throws(() => integrate(['12', sha, '--integrar'], unknown.run), /HTTP 502/)
  assert.equal(unknown.merges.length, 0)
  // Before the first complete run of a workflow there is nothing to hold.
  const first = history(() => '')
  integrate(['12', sha, '--integrar'], first.run)
  assert.equal(first.merges.length, 1)
})

test('asks GitHub whether the head contains the develop branch of now', () => {
  const { run } = mock()
  const compared: string[] = []
  integrate(['12', sha, '--integrar'], (...args) => {
    if (args[1]?.includes('/compare/')) compared.push(args[1])
    return run(...args)
  })
  const path = 'repos/MarcosQuintino0/QA-inteligence/compare/develop...' + sha
  assert.deepEqual(compared, [path, path])
})

test('warns when develop advanced between the last check and the merge', () => {
  const { run, merges } = mock()
  const report = integrate(['12', sha, '--integrar'], (...args) =>
    args[1]?.includes('/commits/') ? args[1] : run(...args),
  )
  assert.equal(merges.length, 1)
  assert.match(report, /ATENÇÃO/)
  assert.doesNotMatch(integrate(['12', sha, '--integrar'], mock().run), /ATENÇÃO/)
  const offline = mock()
  const unknown = integrate(['12', sha, '--integrar'], (...args) => {
    if (args[1]?.includes('/commits/')) throw new Error('HTTP 502')
    return offline.run(...args)
  })
  assert.match(unknown, /Integrado em develop[^]*não consegui conferir/)
})

test('stops if the base advances or the reviewed commit changes before integration', () => {
  for (const args of [
    [{}, 'diverged'],
    [{}, 'ahead', { headRefOid: 'c'.repeat(40) }],
    [{}, 'ahead', { baseRefOid: 'd'.repeat(40) }],
    [{}, 'ahead', { baseRefName: 'main' }],
  ] as const) {
    const [changes, comparison, second] = args
    const { run, merges } = mock(changes, comparison, second)
    assert.throws(() => integrate(['12', sha, '--integrar'], run))
    assert.equal(merges.length, 0)
  }
})

test('a later success of another workflow file never replaces a failure', () => {
  const impostor = { ...linux, detailsUrl: from(9) }
  for (const checks of [
    [
      at(linux, '2026-01-01T10:00:00Z', { conclusion: 'FAILURE' }),
      at(impostor, '2026-01-02T10:00:00Z'),
      windows,
    ],
    [at(impostor, '2026-01-02T10:00:00Z'), windows],
    [{ ...linux, detailsUrl: undefined }, windows],
  ]) {
    const { run, merges } = mock({ statusCheckRollup: checks })
    assert.throws(() => integrate(['12', sha, '--integrar'], run), /repetido|sem aprovação/)
    assert.equal(merges.length, 0)
  }
})

test('a PR that changes what checks it needs an explicit confirmation naming the files', () => {
  const files = 'src/cli.ts\nscripts/ci/plan.ts\n.github/workflows/ci.yml'
  const { run, merges } = mock({}, 'ahead', {}, files)
  assert.throws(
    () => integrate(['12', sha, '--integrar'], run),
    /--confirmar-gates: scripts\/ci\/plan.ts, .github\/workflows\/ci.yml$/,
  )
  assert.equal(merges.length, 0)
  integrate(['12', sha, '--integrar', '--confirmar-gates'], run)
  assert.equal(merges.length, 1)
  for (const file of ['tsconfig.json', '.prettierignore', 'scripts/validar-skills.ts'])
    assert.throws(() => integrate(['12', sha], mock({}, 'ahead', {}, file).run), /confirmar-gates/)
  for (const file of ['quality/test-times.json', '.gitignore'])
    integrate(['12', sha], mock({}, 'ahead', {}, file).run)
})
