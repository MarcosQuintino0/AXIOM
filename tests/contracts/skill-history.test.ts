import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'

import { success } from '../../scripts/lab/comparison/metrics.js'
import { parseBatch } from '../../scripts/lab/comparison/sample.js'
import { compareBatches, evaluateBatch } from '../../scripts/lab/decision.js'
import { parseLedger } from '../../scripts/observatory/history.js'
import { loadData } from '../../scripts/observatory/validation.js'

function load(round: number) {
  return parseBatch(loadData('evals/skills-lab/mesa-v1/' + round + '/batch.json'))
}

test('every published desk check has exactly one matching observation and preserves critical losses', () => {
  const first = load(1)
  const second = load(2)
  const third = load(3)
  const names = new Set(first.expected.map((row) => row.skill))
  const ledger = parseLedger('.', loadData('evals/observatory/history/mesa-v1.json'), names)
  assert.equal(ledger.length, 57)
  for (const batch of [first, second, third]) {
    assert.equal(evaluateBatch(batch).complete, true)
    for (const row of batch.observations) {
      const matches = ledger.filter(
        (item) => item.version === batch.version && item.skill === row.skill,
      )
      assert.equal(matches.length, 1)
      assert.equal(matches[0]?.passed, Number(success(row)))
      assert.equal(matches[0]?.total, 1)
      assert.equal(matches[0]?.model, batch.model)
    }
  }
  const middle = compareBatches(first, second)
  assert.equal(middle.decision, 'regression')
  assert.deepEqual(
    middle.criticalLosses.map((row) => row.skill),
    ['qa-explorar'],
  )
  assert.equal(middle.changePp, 0)
  const final = compareBatches(first, third)
  assert.equal(final.decision, 'gain')
  assert.equal(final.certified, false)
  assert.deepEqual(
    final.gains.map((row) => row.skill),
    ['qa-reportar'],
  )
  assert.deepEqual(final.losses, [])
})

test('the comparison CLI keeps holdout outputs out of the development directory', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'qa-stage-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const baseline = { ...load(1), stage: 'holdout' }
  const candidate = { ...load(3), stage: 'holdout' }
  const entry = resolve('scripts/skills-lab.ts')
  const tsx = import.meta.resolve('tsx')
  writeFileSync(join(cwd, 'a.json'), JSON.stringify(baseline))
  const compare = () =>
    spawnSync(process.execPath, ['--import', tsx, entry, 'compare', 'a.json', 'b.json'], {
      cwd,
      encoding: 'utf8',
    })
  writeFileSync(join(cwd, 'b.json'), JSON.stringify(load(3)))
  assert.match(compare().stderr, /Cannot mix/)
  assert.equal(existsSync(join(cwd, 'artifacts')), false)
  writeFileSync(join(cwd, 'b.json'), JSON.stringify(candidate))
  const result = compare()
  assert.equal(result.status, 0, result.stderr)
  assert.equal(existsSync(join(cwd, 'artifacts/lab/development')), false)
  assert.ok(existsSync(join(cwd, 'artifacts/lab/holdout/comparison.json')))
})
