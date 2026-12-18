import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { feedback } from '../../scripts/engineering/feedback.js'

function workspace(t: TestContext) {
  const original = process.cwd()
  const folder = mkdtempSync(join(tmpdir(), 'qa-summary-'))
  t.after(() => {
    process.chdir(original)
    rmSync(folder, { recursive: true, force: true, maxRetries: 3 })
  })
  process.chdir(folder)
  for (const sub of ['evals/aprendizados', 'evals/results', 'skills/qa-sample']) {
    mkdirSync(sub, { recursive: true })
  }
  writeFileSync('skills/qa-sample/SKILL.md', '')
  return () => JSON.parse(readFileSync('artifacts/engineering/lessons.json', 'utf8')) as unknown
}

function note(marker: string, visibility = 'interna', excerpt = 'A valid synthetic comparison') {
  writeFileSync('evals/results/synthetic-only.md', 'A valid synthetic comparison')
  writeFileSync(
    'evals/aprendizados/APR-0001.md',
    [
      '# APR-0001 · ' + marker,
      '- Visibilidade · ' + visibility,
      '- Estado · observação',
      '- Escopo · qa-sample',
      ...['Intervenção', 'Comparação', 'Resultado', 'Custo', 'Limites', 'Revisão'].map(
        (key) => '- ' + key + ' · ' + marker,
      ),
      '- Evidência · [Relatório](../results/synthetic-only.md)',
      '- Trecho · ' + excerpt,
    ].join('\n'),
  )
}

const ok = { schema: 1, status: 'checked', observations: 1 }
const blocked = { schema: 1, status: 'unavailable', observations: null }

test('a local suggestion can carry text while every saved summary is aggregate only', async (t) => {
  const saved = workspace(t)
  for (const marker of ['synthetic-first', 'synthetic-second']) {
    note(marker)
    const local = await feedback(['lessons', 'qa-sample', marker])
    assert.ok(JSON.stringify(local).includes(marker))
    assert.deepEqual(saved(), ok)
    assert.deepEqual(await feedback(['lessons', 'qa-sample', 'absent']), [])
    assert.deepEqual(saved(), ok)
    assert.deepEqual(await feedback(['lessons']), ['APR-0001'])
    assert.deepEqual(saved(), ok)
    assert.deepEqual(await feedback(['lessons-summary']), ok)
    assert.deepEqual(saved(), ok)
  }
})

test('a callback never receives lesson source material or local query identifiers', async (t) => {
  workspace(t)
  note('synthetic-third')
  const snapshots: unknown[] = []
  const save = (name: string, value: unknown) => snapshots.push([name, value])
  await feedback(['lessons', 'qa-sample', 'synthetic-third'], save)
  await feedback(['lessons-summary'], save)
  assert.deepEqual(snapshots, [
    ['lessons', ok],
    ['lessons', ok],
  ])
})

test('refused or broken input replaces stale summaries without exposing the failing source', async (t) => {
  const saved = workspace(t)
  note('synthetic')
  await feedback(['lessons'])
  for (const failure of [
    () => note('other', 'privada'),
    () => note('other', 'interna', 'Invalid synthetic comparison'),
  ]) {
    failure()
    writeFileSync('artifacts/engineering/lessons.json', '["historical contents"]')
    await assert.rejects(feedback(['lessons-summary']), { message: 'Lesson summary unavailable' })
    assert.deepEqual(saved(), blocked)
  }
  await assert.rejects(feedback(['lessons-summary', 'synthetic-first']), {
    message: 'Lesson summary unavailable',
  })
  assert.deepEqual(saved(), blocked)
})

test('a failed writer does not echo its path in the error message', async (t) => {
  workspace(t)
  note('synthetic')
  const fail = () => {
    throw new Error('synthetic-private-path')
  }
  await assert.rejects(feedback(['lessons-summary'], fail), {
    message: 'Lesson summary unavailable',
  })
})

test('empty, suspended and unrelated lessons remain distinct from invalid catalogs', async (t) => {
  const saved = workspace(t)
  const empty = { ...ok, observations: 0 }
  assert.deepEqual(await feedback(['lessons-summary']), empty)
  assert.deepEqual(saved(), empty)
  note('one two')
  assert.deepEqual(await feedback(['lessons', 'qa-missing', 'one', 'two']), [])
  assert.deepEqual(saved(), ok)
  assert.equal(((await feedback(['lessons', 'qa-sample', 'absent', 'two'])) as unknown[]).length, 1)
  const file = 'evals/aprendizados/APR-0001.md'
  writeFileSync(file, readFileSync(file, 'utf8').replace('observação', 'suspensa'))
  assert.deepEqual(await feedback(['lessons-summary']), empty)
  assert.deepEqual(saved(), empty)
})
