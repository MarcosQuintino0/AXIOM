import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { missionFolder, runMissions } from '../../scripts/observatory/missions/cli.js'
import { buildReport } from '../../scripts/observatory/missions/compare.js'
import { readStore } from '../../scripts/observatory/missions/ledger.js'
import { reconcileSeries } from '../../scripts/observatory/missions/reconcile.js'
import { studySample } from '../../scripts/observatory/missions/sample.js'

function assertCosts(root: string) {
  const report = buildReport(readStore(missionFolder(root)), 'B')
  assert.deepEqual(runMissions(root, ['report', 'B']), report)
  const [series] = report.series
  assert.ok(series)
  assert.deepEqual(
    series.versions.map((v) => [
      v.arm,
      v.cost.operator.total,
      v.cost.proven,
      v.cost.tokensPerProven,
    ]),
    [
      ['B', 350, 2, 175],
      ['R', 214, 2, 107],
    ],
  )
  const file = join(root, 'artifacts', 'observatory', 'missions.html')
  assert.deepEqual(runMissions(root, ['dashboard', 'B']), { file })
  const html = readFileSync(file, 'utf8')
  for (const label of [
    'effect:flow-3',
    'healthy:flow-3',
    'Tokens por missão correta com prova: 175',
    'Tokens por missão correta com prova: 107',
  ])
    assert.ok(html.includes(label), label)
  return html
}

function verifyStudy(root: string, family: string) {
  const { records, manifest, proofs } = studySample(family)
  assert.deepEqual(
    proofs.map((p) => [p.verdict, p.receipt.reread]),
    [
      ['effect', [100, 50]],
      ['healthy', [107, 50]],
      ['effect', [100, 50]],
      ['healthy', [107, 50]],
    ],
  )
  assert.ok(records.every((r) => r.family === family && r.proven && r.verdict === 'correct'))
  const file = 'operators.json'
  writeFileSync(join(root, file), JSON.stringify(records))
  assert.deepEqual(runMissions(root, ['import', file]), { added: 4, duplicates: 0 })
  assert.deepEqual(runMissions(root, ['import', file]), { added: 0, duplicates: 4 })
  const html = assertCosts(root)
  const audit = (input: unknown) => {
    const name = 'manifest.json'
    writeFileSync(join(root, name), JSON.stringify(input))
    const result = reconcileSeries(readStore(missionFolder(root)), input)
    assert.deepEqual(runMissions(root, ['reconcile', name]), result)
    return result
  }
  const full = audit(manifest)
  assert.equal(full.economic, true)
  assert.deepEqual(full.tokens, {
    input: 435,
    output: 86,
    cacheRead: 14,
    cacheWrite: 29,
    total: 564,
  })
  assert.deepEqual(
    full.agents.map((a) => a.duplicates),
    [0, 0, 0, 1],
  )
  const missing = audit({
    ...manifest,
    envelopes: manifest.envelopes.filter((_, i) => records[i]?.arm !== 'R'),
  })
  assert.equal(missing.economic, false)
  assert.equal(missing.tokens, null)
  assert.deepEqual(
    missing.causes.map((c) => c.code),
    ['missing-envelope', 'missing-envelope'],
  )
  assert.deepEqual(
    missing.agents.map((a) => a.functional),
    full.agents.map((a) => a.functional),
  )
  assert.equal(assertCosts(root), html)
  assert.deepEqual(audit(manifest), full)
  assert.deepEqual(runMissions(root, ['import', file]), { added: 0, duplicates: 4 })
  assert.equal(assertCosts(root), html)
}

test('synthetic path study restores missing envelopes without duplicating the ledger', (t) => {
  assert.throws(() => studySample(''), /Invalid synthetic family/)
  for (const family of ['path-lab', 'second-family']) {
    const root = mkdtempSync(join(tmpdir(), 'mission-study-'))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    verifyStudy(root, family)
  }
})
