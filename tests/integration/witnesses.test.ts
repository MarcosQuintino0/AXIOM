import { present, stateFixture } from '../support/fixtures.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { save, digest } from '../../src/core/store.js'
import { witnesses } from '../../src/modules/witnesses.js'
import type { ExperimentStep } from '../../src/modules/planning-types.js'

test('the digest orders failures by dependency, separates different replays and validates integrity', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'qa-witnesses-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const state = {
      runs: [] as Array<{
        id: string
        status: string
        steps: number
        statement: string
        replayOf?: string
        planHash?: string
        resultHash?: string
      }>,
    },
    ctx = { state: stateFixture(state), dir }
  const add = (
    id: string,
    {
      actual = 200,
      replayOf,
      extra = [],
      bad,
      constant,
    }: {
      actual?: number
      replayOf?: string
      extra?: ExperimentStep[]
      bad?: boolean
      constant?: boolean
    } = {},
  ) => {
    mkdirSync(join(dir, id))
    const action = { action: 'api', saveAs: 'res' }
    const steps = [
      action,
      ...extra,
      {
        action: 'assert',
        actual: constant ? 200 : { ref: 'res', path: ['status'] },
        operator: 'equals',
        expected: 409,
      },
    ]
    const result: {
      observations: { action: string; saveAs: string; step: number }[]
      status: string
      error: { action: string; step: number; actual: number; expected: number; operator: string }
      unsettledNetwork?: object[]
    } = {
      observations: [{ ...action, step: 1 }],
      status: 'failed',
      error: { action: 'assert', step: steps.length, actual, expected: 409, operator: 'equals' },
    }
    if (bad) result.unsettledNetwork = [{}]
    const run: (typeof state.runs)[number] = {
      id,
      status: 'failed',
      steps: steps.length,
      statement: 'Cobrança',
      ...(replayOf === undefined ? {} : { replayOf }),
    }
    for (const [name, obj] of [
      ['plan', { steps }],
      ['result', result],
    ] as const) {
      const path = join(dir, id, name + '.json')
      save(path, obj)
      run[`${name}Hash`] = digest(readFileSync(path))
    }
    state.runs.push(run)
  }
  add('E1', { extra: [{ action: 'wait', ms: 50 }] })
  add('E2')
  add('E3', { replayOf: 'E2' })
  add('E4', { replayOf: 'E2', actual: 201 })
  add('E5', { constant: true })
  add('E6', { bad: true })
  const candidates = witnesses(ctx).candidates
  assert.deepEqual(
    candidates.map((c) => c.run),
    ['E2', 'E3', 'E4', 'E1'],
  )
  assert.equal(present(candidates.at(-1)).intervening, 1)
  assert.equal(present(candidates[1]).identical, true)
  assert.equal(present(candidates[2]).identical, false)
  save(join(dir, 'E2/result.json'), {})
  assert.throws(() => witnesses(ctx), /alterada/)
})
