import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { readBody } from '../../src/cli/input.js'
import { loadRunState } from '../../src/core/session/state.js'
import { checkOutput, read, requireThat, save } from '../../src/core/store.js'
import { targetRole, waitState } from '../../src/tools/browser-operation.js'
import { stateFixture } from '../support/fixtures.js'

function workdir(t: TestContext) {
  const path = mkdtempSync(join(tmpdir(), 'qa-runtime-'))
  t.after(() => rmSync(path, { recursive: true, force: true }))
  return path
}

test('legacy store checks distinguish directory outputs, new paths and regular files', (t) => {
  const dir = workdir(t)
  const file = join(dir, 'record.json')
  checkOutput(dir, true)
  assert.throws(() => checkOutput(dir), /Saída de QA inválida/)
  checkOutput(file)
  save(file, { amount: 10 })
  checkOutput(file)
  assert.throws(() => checkOutput(file, true), /Saída de QA inválida/)
  const record = read<{ amount: number }>(file)
  requireThat(record.amount === 10, 'Expected a persisted amount')
  assert.throws(
    () => requireThat(record.amount > 10, 'Amount too small'),
    /^Error: Amount too small$/,
  )
})

test('file and stdin preserve the same JSON values with a leading BOM', (t) => {
  const input = '\uFEFF{"values":[null,false,0,"á"]}'
  const file = join(workdir(t), 'plan.json')
  writeFileSync(file, input)
  const expected = { values: [null, false, 0, 'á'] }
  assert.deepEqual(readBody(file), expected)
  const entry = new URL('../../src/cli/input.ts', import.meta.url)
  const source =
    'import { readBody } from ' +
    JSON.stringify(entry.href) +
    ';process.stdout.write(JSON.stringify(readBody()))'
  const result = spawnSync(
    process.execPath,
    ['--import', 'tsx', '--input-type=module', '--eval', source],
    { input, encoding: 'utf8' },
  )
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stdout, JSON.stringify(expected))
  writeFileSync(file, '{"values":')
  assert.throws(() => readBody(file), SyntaxError)
})

test('sessions retain older hypotheses but reject malformed optional evidence fields', (t) => {
  const file = join(workdir(t), 'state.json')
  const claim = { id: 'H1', statement: 'The total includes tax', at: '2026-01-01T00:00:00Z' }
  const state = stateFixture({ hypotheses: [claim] })
  save(file, state)
  assert.deepEqual(loadRunState(file, state.missionHash).hypotheses, [claim])
  const complete = { ...claim, source: 'Cart', expected: '12', alternative: 'Reduced tax' }
  save(file, { ...state, hypotheses: [complete] })
  assert.deepEqual(loadRunState(file, state.missionHash).hypotheses, [complete])
  for (const key of ['source', 'expected', 'alternative']) {
    save(file, { ...state, hypotheses: [{ ...claim, [key]: { amount: 12 } }] })
    assert.throws(() => loadRunState(file, state.missionHash), /Invalid session records/)
  }
})

test('role targets preserve case-insensitive names but reject typos before a zero-count assertion', () => {
  assert.equal(targetRole('BUTTON'), 'button')
  assert.equal(targetRole('menuitemcheckbox'), 'menuitemcheckbox')
  assert.equal(targetRole('treeitem'), 'treeitem')
  for (const invalid of ['buton', 'constructor', ' ', '', 0, null]) {
    assert.throws(() => targetRole(invalid), /target\.role/)
  }
})

test('wait targets default to visibility and reject states outside the locator contract', () => {
  assert.equal(waitState(undefined), 'visible')
  assert.equal(waitState(null), 'visible')
  for (const state of ['visible', 'hidden', 'attached', 'detached']) {
    assert.equal(waitState(state), state)
  }
  for (const invalid of ['disabled', 'VISIBLE', '', true, 0, {}]) {
    assert.throws(() => waitState(invalid), /wait\.state/)
  }
})
