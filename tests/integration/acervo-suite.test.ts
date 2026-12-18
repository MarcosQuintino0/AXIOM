import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import type { ExperimentPlan } from '../../src/contracts/planning.js'
import { save, withRun } from '../../src/core/store.js'
import { close, experiment } from '../../src/modules/investigation.js'
import { plan } from '../../src/modules/planning.js'
import { release } from '../../src/modules/release.js'
import { review } from '../../src/modules/review.js'
import { suite } from '../../src/modules/suite.js'
import type { ExperimentOptions } from '../../src/tools/browser.js'
import { field, present } from '../support/fixtures.js'

// Synthetic open data only: loopback URL, fictitious project and finding.
const mission = {
  project: 'acervo-sintetico',
  version: '4.9',
  prompt: 'Conferir a decisão de entrega',
  mode: 'ticket',
  authorized: true,
  environment: 'lab',
  url: 'http://127.0.0.1:3000/',
  ticket: { id: 'S-1', acceptanceCriteria: ['Total exibido igual ao calculado'] },
  budget: { maxAgents: 1, maxTokens: 500, maxRuns: 4, maxSteps: 10, maxMinutes: 5 },
}

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-acervo-suite-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  save(join(root, 'mission.json'), mission)
  return root
}

const central: ExperimentPlan = {
  risks: ['R1'],
  hypothesis: 'total divergente',
  expected: 'total igual ao calculado',
  source: 'critério sintético',
  alternative: 'arredondamento',
  steps: [{ action: 'assert', actual: { target: '#total' }, operator: 'equals', expected: 2 }],
}

const runner = async ({ steps }: ExperimentOptions) => ({
  status: field(present(steps)[0], 'expected') === 2 ? 'failed' : 'passed',
  error: { action: 'assert', step: 1 },
  observations: [{ step: 1, action: 'assert' }],
})

const analysis = {
  changes: [{ id: 'C1', source: 'total.ts', repository: 'api', status: 'M', layer: 'backend' }],
  risks: [],
  provenance: { repositories: [] },
  gaps: [],
}

const decision = {
  finding: 'F1',
  verdict: 'confirmed',
  reason: 'divergência reproduzida',
  reviewer: 'revisor-sintetico',
  reproduction: 'controle independente',
}

const fixedEntry = (version: string) => ({
  version,
  entries: [{ type: 'fixed', finding: 'F1', changes: ['C1'], text: 'Total corrigido' }],
})

test('a confirmed finding without a fix retest stays out of the delivery across release and suite', async (t) => {
  const root = fixture(t)
  await withRun(root, 'test', async (ctx) => {
    plan(ctx, { risks: [{ area: 'API', title: 'Total calculado', reason: 'contrato' }] })
    await experiment(ctx, central, runner)
    close(ctx, {
      summary: 'divergência no total',
      limitations: [],
      discarded: [],
      findings: [
        {
          ...central,
          title: 'Total divergente',
          observed: '3',
          impact: 'valor incorreto',
          steps: 'consultar total',
          run: 'E1',
        },
      ],
    })
    review(ctx, decision)
    ctx.state.analysis = analysis

    // A fix note with no registered bug or retest is refused and no draft is written.
    for (const version of ['4.9', '4.8']) {
      assert.throws(() => release(ctx, fixedEntry(version)), {
        code: 'ENOENT',
        path: join(ctx.dir, 'bugs', 'F1', 'bug.json'),
      })
      assert.equal(existsSync(join(ctx.dir, 'release.json')), false)
      assert.equal(existsSync(join(ctx.dir, 'release.md')), false)
    }

    // Without entries the draft keeps the confirmed finding as a pending point, never as a fix.
    const draft = release(ctx, { version: '4.9' })
    assert.equal(draft.status, 'draft')
    assert.equal(draft.version, '4.9')
    assert.deepEqual(draft.entries, [])
    assert.deepEqual(draft.outstanding, [
      { id: 'F1', title: 'Total divergente', status: 'confirmado na versão investigada' },
    ])
    const md = readFileSync(join(ctx.dir, 'release.md'), 'utf8')
    assert.ok(!md.includes('## Correções'))
    assert.ok(!md.includes('Reteste'))
    assert.ok(md.includes('Pontos de atenção na versão investigada'))
    assert.ok(md.includes('Nenhuma publicação foi feita'))

    // The suite inventories the same finding as ineligible: no bug, no retest, no automation.
    const listed = await suite(ctx)
    assert.deepEqual(listed.selection, [])
    assert.deepEqual(listed.accounting.inventory, ['F1'])
    assert.deepEqual(listed.accounting.ineligible, ['F1'])
    assert.deepEqual(listed.accounting.selected, [])
    assert.equal(listed.accounting.conclusion, 'not-run')
    assert.equal(listed.accounting.regressionConfirmed, false)
    assert.equal(listed.accounting.counts.executed, 0)
    await assert.rejects(suite(ctx, { findings: ['F1'] }), /indisponível/)
    await assert.rejects(suite(ctx, { findings: ['F2'] }), /indisponível/)
    await assert.rejects(
      suite(ctx, { findings: ['F1'], execute: true, synthetic: true, version: '4.9' }),
      /indisponível/,
    )
    assert.equal(existsSync(join(ctx.dir, 'suites')), false)
  })

  // A later refutation removes the pending point; it never turns into a fix.
  await withRun(root, 'test', (ctx) => {
    review(ctx, { ...decision, verdict: 'refuted', reason: 'controle não reproduziu' })
    ctx.state.analysis = analysis
    const draft = release(ctx, { version: '4.9' })
    assert.deepEqual(draft.outstanding, [])
    assert.deepEqual(draft.entries, [])
    assert.throws(() => release(ctx, fixedEntry('4.9')), /confirmada/)
  })
})
