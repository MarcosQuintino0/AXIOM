import assert from 'node:assert/strict'
import test from 'node:test'

import { integrate } from '../../scripts/integrar.js'

const sha = 'a'.repeat(40)
const ok = (workflowName: string, name: string) => ({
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

function mock(changes: object = {}, comparison = 'ahead', second: object = {}) {
  let views = 0
  const merges: string[][] = []
  function run(...args: string[]) {
    if (args[0] === 'api') return comparison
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
