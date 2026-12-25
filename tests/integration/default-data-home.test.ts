import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'

import { startPanel } from '../../src/cli/axiom.js'
import { listHypotheses, recordOutcome } from '../../src/modules/performance/shared/hypotheses.js'

/** Point the home folder of this process to an empty one, as on another computer. */
function emptyUser(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'qa-user-'))
  const before = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE }
  Object.assign(process.env, { HOME: home, USERPROFILE: home })
  t.after(() => {
    for (const [name, value] of Object.entries(before))
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    rmSync(home, { recursive: true, force: true })
  })
  // Never let a mistake here reach the private data of a real user.
  assert.equal(homedir(), home)
  return home
}

for (const name of ['.axiom', '.qa-intelligence'])
  test(`without a variable the panel keeps its history in ${name}`, async (t) => {
    const home = emptyUser(t)
    mkdirSync(join(home, name))
    const panel = await startPanel({})
    await panel.close()
    assert.ok(existsSync(join(home, name, 'axiom', 'axiom.db')))
  })

test('without a variable the measurements are saved in the same private folder', (t) => {
  const home = emptyUser(t)
  const mission = { dir: join(home, 'evidencias'), mission: { produto: 'Loja' } }
  const outcome = {
    id: 'c1',
    alvo: 'GET /itens',
    hipotese: 'Buscar os itens em lote',
    diffs: [],
    situacao: 'promissor' as const,
    medido: 'sem ganho',
    motivos: ['ganho menor que 10%'],
  }
  recordOutcome(mission, outcome, {})
  const explicit = { QA_PERFORMANCE_HOME: join(home, '.axiom', 'performance') }
  assert.match(listHypotheses('Loja', explicit), /Buscar os itens em lote/)
})
