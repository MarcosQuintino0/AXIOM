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
const tests = ok('Qualidade', 'Testes')
const windows = ok('Qualidade', 'Windows')
const skills = ok('Contrato das skills', 'Skills')
const linuxStatic = ok('Qualidade', 'Estática Linux')
const windowsStatic = ok('Qualidade', 'Estática Windows')
const required = [tests, windows, skills, linuxStatic, windowsStatic]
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
      ].map((change) => [...others, { ...job, ...change }]),
    ]) {
      const { run, merges } = mock({ statusCheckRollup: checks })
      assert.throws(() => integrate(['12', sha, '--integrar'], run))
      assert.equal(merges.length, 0)
    }
  }
})

test('rejects another source, main, a draft, pending checks or ambiguous validation', () => {
  for (const change of [
    { baseRefName: 'main' },
    { baseRefOid: 'not-a-sha' },
    { isDraft: 'false' },
    { statusCheckRollup: [...required, { ...skills, name: {} }] },
    { isDraft: true },
    { state: 'CLOSED' },
    { isCrossRepository: true },
    { headRefName: 'main' },
    { number: 13 },
    { reviewDecision: 'CHANGES_REQUESTED' },
    { mergeable: 'CONFLICTING' },
    { statusCheckRollup: [] },
    { statusCheckRollup: [tests, windows, tests, skills] },
    { statusCheckRollup: [windows, skills] },
    { statusCheckRollup: [tests, skills] },
    { statusCheckRollup: [tests, windows] },
    { statusCheckRollup: [tests, { ...windows, conclusion: 'FAILURE' }, skills] },
    { statusCheckRollup: [tests] },
    { statusCheckRollup: [tests, windows, { ...skills, status: 'IN_PROGRESS' }] },
    { statusCheckRollup: [{ ...tests, conclusion: 'FAILURE' }, windows, skills] },
    { statusCheckRollup: [...required, { state: 'PENDING' }] },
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
