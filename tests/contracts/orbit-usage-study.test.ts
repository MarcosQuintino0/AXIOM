import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import type { Observatory } from '../../scripts/observatory/types.js'
import type { DashboardRun } from '../../scripts/observatory/view/hub.js'
import { executions, usage } from '../../scripts/observatory/view/usage.js'
import { operationStudy } from '../../scripts/observatory/view/usage-study-data.js'

const data: Observatory = {
  revision: 'abc123def456',
  generatedAt: '2026-12-19T12:30:00Z',
  skills: [],
  engineering: [],
}
const run: DashboardRun = {
  map: { revision: data.revision, commits: 0, nodes: [], issues: [] },
  results: [],
  campaigns: [],
  unavailableStudies: [],
}

function publicRows(): string[][] {
  const path = new URL('../../evals/results/operacao-20261219.md', import.meta.url)
  return readFileSync(path, 'utf8')
    .split(/\r?\n/u)
    .filter((line) => line.startsWith('| '))
    .map((line) =>
      line
        .slice(1, -1)
        .split('|')
        .map((cell) => cell.trim()),
    )
}

function decimal(value: string): number {
  return Number(value.replace(',', '.'))
}

test('all six public arm compositions and quality metrics agree with the published results table', () => {
  const rows = publicRows()
  const arms = operationStudy.samples.flatMap((sample) => [...sample.arms])
  const extract = (label: string) => {
    const row = rows.find((columns) => columns[0] === label)
    assert.ok(row, label)
    return row.slice(1)
  }
  const partNames = ['Entrada', 'Saída', 'Cache lido', 'Cache gravado']
  for (const [index, name] of partNames.entries()) {
    assert.deepEqual(
      arms.map((arm) => arm.parts[index]),
      extract(name).map(decimal),
    )
  }
  assert.deepEqual(
    arms.map((arm) => arm.parts.reduce<number>((sum, part) => sum + part, 0)),
    extract('Tokens').map(decimal),
  )
  assert.deepEqual(
    arms.map((arm) => arm.correct),
    extract('Acertos').map(decimal),
  )
  assert.deepEqual(
    arms.map((arm) => arm.seconds),
    extract('Mediana').map(decimal),
  )
  assert.deepEqual(
    arms.map((arm) => arm.dollars),
    extract('US$ estimados').map(decimal),
  )
  assert.deepEqual(
    arms.map((arm) => arm.incomplete),
    extract('Não concluídas').map(decimal),
  )
  assert.deepEqual(
    arms.map((arm) => [...arm.wilson]),
    extract('IC 95% de Wilson (%)').map((cell) => cell.split(' a ').map(decimal)),
  )
})

test('all twelve anonymous public mission deltas match the report without inferring individual success', () => {
  const published = publicRows().filter((row) => row[0] === 'Missões')
  const deltas = published.map((row) => row.slice(2).map(decimal))
  assert.deepEqual(operationStudy.missionPairs, deltas)
  const view = executions(data, run)
  assert.match(view, /Decisões com prova · A<\/dt><dd>10 de 12/)
  assert.match(view, /Decisões com prova · B<\/dt><dd>6 de 12/)
  assert.match(
    view,
    /<th scope="row">5<small>Recusa de B<\/small><\/th><td data-outcome="-1">Perda \(−1\)<\/td><td>−23,34 s<\/td><td>−5\.877<\/td>/,
  )
  assert.match(
    view,
    /<th scope="row">9<\/th><td data-outcome="1">Ganho \(\+1\)<\/td><td>\+10,28 s<\/td><td>\+2\.626<\/td>/,
  )
  assert.match(view, /p = 0,22/)
  assert.match(view, /\+12,61%/)
  assert.match(view, /\+3,42%/)
  assert.match(view, /tempo inclui a ponte/)
  assert.match(view, /npm run measure -- missions dashboard/)
})

test('the reviewed public cost study is usable without local campaigns and shows cache, uncertainty and source', () => {
  const html = usage(data, run)
  assert.match(html, /Sem campanhas locais registradas/)
  assert.match(html, /Todas as barras usam a mesma escala, de 0 a 186\.601 tokens/)
  assert.equal(html.match(/class="orbit-usage__bar"/g)?.length, 6)
  assert.match(html, /20 de 24 acertos/)
  assert.match(html, /186\.601 tokens · US\$ 0,87 estimados/)
  assert.match(html, /cerca de US\$ 0,365/)
  assert.match(html, /Cache lido<\/th><td>58\.860<\/td><td>55\.590/)
  assert.match(html, /Cache gravado<\/th><td>71\.506<\/td><td>74\.828/)
  assert.match(
    html,
    /IC 95% de Wilson para a taxa de acerto<\/th><td>55,2 a 95,3%<\/td><td>25,38 a 74,62%/,
  )
  for (const page of [usage, executions]) {
    const view = page(data, run)
    assert.match(
      view,
      /data-jump="goals" data-area="orchestration" data-goal-id="orchestration-supported-decisions"/,
    )
    assert.match(view, /blob\/abc123def456\/evals\/results\/operacao-20261219\.md/)
  }
})

test('missing review status or an unavailable EXP-0009 hides its entire public block', () => {
  const { unavailableStudies: _review, ...withoutReview } = run
  for (const page of [usage, executions]) {
    for (const state of [withoutReview, { ...run, unavailableStudies: ['EXP-0009'] }]) {
      const html = page(data, state)
      assert.match(html, /Sem campanhas locais registradas/)
      assert.doesNotMatch(
        html,
        /EXP-0009|operacao-20261219|data-area="orchestration"|13,26|186\.601|Inspecionar os 12 pares/,
      )
    }
    assert.match(page(data, { ...run, unavailableStudies: ['EXP-0010'] }), /EXP-0009/)
  }
})
