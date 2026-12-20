import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { plan, type Result } from '../../scripts/gates/policy.js'
import { saveCampaign } from '../../scripts/measurements/history.js'
import { measurements } from '../../scripts/observatory/dashboard.js'
import type { Observatory } from '../../scripts/observatory/types.js'
import type { DashboardRun } from '../../scripts/observatory/view/hub.js'
import { executions, usage } from '../../scripts/observatory/view/usage.js'
import type { CampaignMeasurement } from '../../scripts/observatory/view/usage-data.js'

const data: Observatory = {
  generatedAt: '2026-12-19T12:30:00Z',
  revision: 'abc123def456',
  skills: [],
  engineering: [],
}
const base: DashboardRun = {
  map: { revision: data.revision, commits: 0, nodes: [], issues: [] },
  results: [],
}
const older: CampaignMeasurement = {
  startedAt: '2026-12-17T11:14:00Z',
  durationMs: 3400,
  tokens: 225,
  distinct: 3,
}
const zero: CampaignMeasurement = {
  startedAt: '2026-12-18T12:05:00Z',
  durationMs: 0,
  tokens: 0,
  distinct: 0,
}
const undated: CampaignMeasurement = {
  startedAt: null,
  durationMs: null,
  tokens: null,
  distinct: null,
}

test('campaign history unavailable, empty and undated render distinct states', () => {
  for (const page of [usage, executions]) {
    assert.match(page(data, base), /Histórico de campanhas indisponível/)
    assert.match(page(data, { ...base, campaigns: [] }), /Sem campanhas locais registradas/)
  }
  const run = { ...base, campaigns: [undated] }
  assert.match(usage(data, run), /campanhas desta amostra estão sem data/)
  assert.doesNotMatch(usage(data, run), /Última campanha com data/)
  const detail = executions(data, run)
  assert.match(detail, /Data ausente/)
  assert.match(detail, /contagem de defeitos confirmados está ausente/)
  assert.doesNotMatch(detail, />0 (?:tokens|ms)</)
})

test('the latest dated campaign retains measured zero and defines no rate at zero defects', () => {
  const run = { ...base, campaigns: [zero, undated, older] }
  const html = usage(data, run)
  assert.match(html, /18\/12\/2026, 12:05 UTC/)
  assert.match(html, />0 tokens</)
  assert.match(html, />0 ms</)
  assert.match(html, /registrou zero defeitos confirmados/)
  assert.doesNotMatch(html, /225 tokens|17\/12\/2026/)
  const list = executions(data, run)
  assert.match(list, /18\/12\/2026[\s\S]+17\/12\/2026[\s\S]+Data ausente/)
  assert.equal(list.match(/<details class="orbit-usage__campaign">/g)?.length, 3)
  assert.match(list, /Tokens por defeito<\/dt><dd>75 tokens/)
  assert.match(list, /Tempo por defeito<\/dt><dd>1,13 s/)
  assert.match(list, /Custo estimado por defeito<\/dt><dd class="orbit-usage__missing">Sem medição/)
})

test('an incomplete latest campaign never fills its totals from an older record', () => {
  const newest = { ...undated, startedAt: '2026-12-19T02:01:00Z' }
  const html = usage(data, { ...base, campaigns: [older, newest] })
  assert.match(html, /19\/12\/2026/)
  assert.match(html, /Tokens<\/dt><dd class="orbit-usage__missing">Sem medição/)
  assert.match(html, /contagem de defeitos confirmados está ausente/)
  assert.doesNotMatch(html, /225 tokens/)
})

test('only scoped counters and model ordinals cross from verified history into the dashboard', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qa-orbit-usage-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const directory = join(root, 'artifacts', 'measurements', 'campaigns')
  const pricing = { input: 2, output: 4, cached: 1 }
  const agents = [
    {
      agent: 'private-alfa',
      model: 'private-model',
      pricing,
      input: 1000,
      output: 50,
      cached: 400,
    },
    {
      agent: 'private-bravo',
      model: 'private-model',
      pricing,
      input: 200,
      output: 20,
      cached: 100,
    },
    { agent: 'private-charlie', model: 'distinct-model', pricing, input: 0, output: 0, cached: 0 },
  ]
  saveCampaign(
    directory,
    {
      id: 'hidden-campaign',
      approved: true,
      currency: 'BRL',
      maxCost: 1,
      maxTokens: 10_000,
      agents: agents.map((entry) => ({ ...entry, input: Math.max(1, entry.input) })),
    },
    {
      startedAt: older.startedAt,
      durationMs: 920,
      usage: agents,
      confirmedIssues: ['issue-one', 'issue-one', 'issue-two'],
      arbitrary: 'unexpected-private-data',
    },
  )
  const plain = measurements(root)
  assert.deepEqual(plain?.[0], {
    startedAt: '2026-12-17T11:14:00.000Z',
    durationMs: 920,
    tokens: 1270,
    distinct: 2,
  })
  const campaigns = measurements(root, true)
  assert.deepEqual(
    campaigns?.[0]?.usage?.agents.map((agent) => agent.modelNumber),
    [1, 1, 2],
  )
  assert.match(usage(data, { ...base, campaigns }), /Custo estimado<\/dt><dd>0,00218 BRL/)
  const html = executions(data, { ...base, campaigns })
  assert.match(html, /0,00109 BRL/)
  assert.match(html, /635 tokens/)
  assert.match(html, /460 ms/)
  assert.match(html, /cobrança efetiva fica indisponível/)
  assert.doesNotMatch(
    JSON.stringify(campaigns) + html,
    /hidden-campaign|private-|distinct-model|issue-one|issue-two/,
  )
})

test('a present campaign can have measured usage and a missing price', () => {
  const row = {
    ...older,
    usage: {
      input: 10,
      output: 2,
      cached: null,
      estimatedCost: null,
      currency: 'USD',
      agents: [
        { modelNumber: 1, input: 10, output: 2, cached: null, estimatedCost: null, tokens: 12 },
      ],
    },
  }
  const html = usage(data, { ...base, campaigns: [row] })
  assert.match(html, /Agente 1/)
  assert.match(html, /Modelo 1/)
  assert.match(html, /12 tokens/)
  assert.match(html, /Cache na entrada<\/dt><dd class="orbit-usage__missing">Sem medição/)
  assert.doesNotMatch(html, /0,00 USD/)
})

test('invalid local campaign history stays unavailable in both projections', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qa-orbit-usage-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const directory = join(root, 'artifacts', 'measurements', 'campaigns')
  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, 'bad.json'), '{')
  assert.equal(measurements(root, true), undefined)
  assert.equal(measurements(root), undefined)
})

test('current validation metrics use only command results and keep campaign duration separate', () => {
  const outcomes: Result['status'][] = ['passed', 'failed', 'unavailable']
  const results = plan('release')
    .slice(0, 3)
    .map((rule, index): Result => {
      const status = outcomes[index] ?? 'unavailable'
      return {
        ...rule,
        status,
        exitCode: status === 'passed' ? 0 : status === 'failed' ? 1 : null,
        warnings: [],
        durationMs: index === 2 ? 12000 : 800,
      }
    })
  const html = executions(data, { ...base, results, campaigns: [older] })
  assert.match(html, /Tempo por defeito<\/dt><dd>1,13 s/)
  assert.match(html, /Controles aprovados<\/dt><dd>1 de 2/)
  assert.match(html, /Registros indisponíveis<\/dt><dd>1/)
  assert.match(html, /Duração somada<\/dt><dd>1,6 s/)
  assert.match(html, /data-jump="quality"/)
  assert.match(html, /data-jump="usage"/)
  assert.match(usage(data, base), /data-jump="executions"/)
})
