import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import test from 'node:test'

import { unavailableStudies } from '../../scripts/observatory/goals/index.js'
import { groupHistory } from '../../scripts/observatory/history.js'
import { buildObservatory } from '../../scripts/observatory/report.js'
import type { Measurement, Observatory, SkillDetail } from '../../scripts/observatory/types.js'
import { comparison, evolution, research } from '../../scripts/observatory/view/research.js'
import { evidence, versionPairs } from '../../scripts/observatory/view/research-model.js'

const version = 'a92d5bd'
const baseline: Measurement = {
  skill: 'qa-investigar',
  metric: 'Cenários concluídos',
  kind: 'outcome',
  protocol: 'Protocolo sintético',
  model: 'Modelo sintético',
  version: 'referência',
  date: '2026-07-20',
  passed: 5,
  total: 9,
  source: 'docs/validacao-v9.md',
  note: 'Caso sintético de desenvolvimento',
}
const candidate: Measurement = { ...baseline, version: 'candidata', passed: 4 }

function fixture(points: Measurement[]): Observatory {
  const skills = [...Map.groupBy(points, (point) => point.skill)].map(
    ([name, measurements]): SkillDetail => ({
      name,
      category: 'Use',
      purpose: 'Synthetic fixture',
      missingInput: '',
      metric: '',
      tools: [],
      limits: [],
      cases: [],
      checks: [],
      series: groupHistory(measurements),
    }),
  )
  return { revision: version, generatedAt: '2026-07-20T12:00:00Z', skills, engineering: [] }
}

test('same-day alternatives show the two numerators, the denominator, and a signed percentage-point delta', () => {
  const data = fixture([baseline, candidate])
  const html = comparison(data)
  assert.match(html, /Alternativas na mesma data/)
  assert.match(html, /referência .*→.* candidata/)
  assert.match(html, /55,56% <small>5\/9<\/small>/)
  assert.match(html, /44,44% <small>4\/9<\/small>/)
  assert.match(html, /data-direction="down">-11,11 p\.p\./)
  assert.match(html, /blob\/a92d5bd\/docs\/validacao-v9\.md/)
  assert.match(html, /Uma conclusão sobre adoção depende da decisão documentada/)
  assert.doesNotMatch(evolution(data), /Cenários concluídos/)
})

test('changes in a comparison boundary keep both observations but never yield a cross-series delta', () => {
  const changes: Partial<Measurement>[] = [
    { skill: 'qa-explorar' },
    { metric: 'Outra métrica' },
    { kind: 'behavior' },
    { protocol: 'Outro protocolo' },
    { model: 'Outro modelo' },
    { total: 10 },
    { cohort: 'a'.repeat(64) },
    { round: 1 },
  ]
  for (const change of changes) {
    const data = fixture([baseline, { ...candidate, ...change }])
    assert.equal(versionPairs(data).length, 0)
    assert.match(comparison(data), /Sem par de versões/)
    assert.match(research(data), /55,56% <small>5\/9<\/small>/)
    assert.match(research(data), /<small>4\/(9|10)<\/small>/)
  }
})

test('documented rounds on the same date form a sequence and retain first and adjacent comparisons', () => {
  const final = { ...candidate, passed: 6, version: 'terceira', round: 3 }
  const initial = { ...baseline, round: 1 }
  const intermediate = { ...candidate, round: 2 }
  const data = fixture([final, initial, intermediate])
  const pairs = versionPairs(data).map(([pair]) => [pair?.baseline.round, pair?.measured.round])
  assert.deepEqual(pairs, [
    [2, 3],
    [1, 3],
    [1, 2],
  ])
  const html = evolution(data)
  const labels = [1, 2, 3].map((round) => html.indexOf(`Rodada ${round}`))
  assert.ok(labels.every((label) => label >= 0))
  assert.deepEqual(
    [...labels].sort((a, b) => a - b),
    labels,
  )
  assert.match(comparison(data), /Medições em sequência/)
  assert.match(comparison(data), /data-direction="up">\+22,22 p\.p\./)
})

test('separate comparisons keep each denominator and distinguish an observed zero from missing data', () => {
  const sameScore = { ...candidate, passed: baseline.passed }
  const secondMetric: Measurement = {
    ...baseline,
    metric: 'Controles corretos',
    total: 1,
    passed: 0,
  }
  const data = fixture([
    baseline,
    sameScore,
    secondMetric,
    { ...secondMetric, version: 'candidata' },
  ])
  const pairs = versionPairs(data)
  assert.equal(pairs.length, 1)
  assert.deepEqual(
    pairs[0]?.map((pair) => pair.baseline.total),
    [9, 1],
  )
  assert.match(comparison(data), /data-direction="flat">0 p\.p\./)
  assert.match(comparison(data), /0% <small>0\/1<\/small>/)
  assert.match(comparison(fixture([])), /Sem par de versões/)
  assert.match(research(fixture([])), /Nenhuma medição publicada/)
  assert.match(evolution(fixture([])), /Nenhum marco de engenharia registrado/)
})

test('a chronology containing multiple alternatives never compares unmatched alternatives', () => {
  const data = fixture([baseline, candidate, { ...baseline, date: '2026-07-21', passed: 6 }])
  assert.equal(versionPairs(data).length, 0)
  assert.match(evolution(data), /Rodada|Histórico das skills/)
  assert.match(evolution(data), /66,67% <small>6\/9<\/small>/)
  assert.doesNotMatch(evolution(data), /44,44%/)
})

test('evidence links PRs recorded under the current and the former repository name', () => {
  for (const name of ['AXIOM', 'QA-inteligence']) {
    const url = 'https://github.com/MarcosQuintino0/' + name + '/pull/12'
    assert.match(evidence(url, version), new RegExp('href="' + url + '"', 'u'))
  }
  assert.doesNotMatch(evidence('https://github.com/MarcosQuintino0/OUTRO/pull/12', version), /href/)
})

test('source links stay on the repository allowlist and observation text stays inert', () => {
  const input = '<script>private()</script>'
  const data = fixture([{ ...baseline, metric: input, note: input, source: 'javascript:alert(1)' }])
  const html = research(data)
  assert.doesNotMatch(html, /<script>|href="javascript:/)
  assert.match(html, /&lt;script&gt;private\(\)&lt;\/script&gt;/)
  assert.equal(
    evidence('evals/results/../../private.md', version),
    'evals/results/../../private.md',
  )
  assert.equal(
    evidence('https://example.invalid/private', version),
    'https://example.invalid/private',
  )
})

test('each unavailable featured study hides its recorded counts, decision and detail links', () => {
  const data = fixture([baseline])
  assert.doesNotMatch(research(data), /orb-research-study-score/)
  assert.match(research(data, []), /Após o corte, a entrega exigia pelo menos 22 de 24/)
  const studies = ['EXP-0010', 'EXP-0014', 'EXP-0015']
  for (const unavailable of studies) {
    const html = research(data, [unavailable])
    const cards = html.match(
      /<article class="orb-research-card orb-research-study">[\s\S]*?<\/article>/gu,
    )
    assert.equal(cards?.length, studies.length)
    for (const study of studies) {
      const card = cards?.find((entry) => entry.includes(`<code>${study}</code>`))
      assert.ok(card, `Missing card for ${study}`)
      if (study === unavailable) {
        assert.match(card, /Resultado indisponível/)
        assert.doesNotMatch(card, /orb-research-study-score|Adoção|<details|<a |data-jump=/)
      } else {
        assert.match(card, /orb-research-study-score/)
        assert.match(card, /Adoção/)
      }
    }
    assert.match(html, /55,56% <small>5\/9<\/small>/)
  }
})

test('reviewed checkout data exposes the real study sources, milestones and routing boundary', () => {
  const data = buildObservatory(process.cwd())
  const experiments = research(data, unavailableStudies(process.cwd()))
  const timeline = evolution(data)
  const pairs = comparison(data)
  assert.match(experiments, /Índice de hipóteses/)
  assert.match(experiments, /Adoção.*Releitura obrigatória rejeitada/)
  assert.match(experiments, /Seleção de skill/)
  assert.match(experiments, /data-jump="laboratory"/)
  assert.match(timeline, /Marcos de engenharia/)
  assert.match(timeline, /Abrir registro do marco/)
  assert.match(timeline, /Rodada 3/)
  assert.match(pairs, /Detecção por oportunidade/)
  assert.match(pairs, /77,78% <small>7\/9/)
  assert.match(pairs, /66,67% <small>6\/9/)
  assert.doesNotMatch(pairs, /Roteamento v1/)

  const paths = Array.from(
    experiments.matchAll(/\/blob\/[a-f\d]+\/([^"<>]+)/gu),
    ([, path]) => path,
  )
  assert.ok(paths.length >= 10)
  assert.ok(paths.every((path) => path && existsSync(path)))
})
