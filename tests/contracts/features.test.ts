import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadCatalog } from '../../scripts/observatory/catalog.js'
import { buildFeatureMap, checkReferences } from '../../scripts/observatory/features/model.js'
import { exportFeatures } from '../../scripts/observatory/features/output.js'
import { renderFeatures } from '../../scripts/observatory/features/view/index.js'
import { present, record } from '../support/fixtures.js'

const repo = fileURLToPath(new URL('../..', import.meta.url))

function checkout(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-feature-export-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  for (const entry of [
    'skills',
    'engineering-skills',
    'evals/skills',
    'quality',
    'src',
    'package.json',
  ]) {
    cpSync(join(repo, entry), join(root, entry), { recursive: true })
  }
  return root
}

test('the offline export is deterministic, detects stale content and invalidates a failed refresh', (t) => {
  const root = checkout(t)
  const file = exportFeatures(root)
  const bytes = () => readFileSync(file, 'utf8')
  const original = bytes()
  assert.doesNotMatch(original, /<script\b|<link\b/i)
  assert.equal(exportFeatures(root, true), file)
  const cases = join(root, 'evals/skills/qa-investigar/cases.json')
  const text = readFileSync(cases, 'utf8')
  const replacement = 'Investigue <teste> & "exemplo"'
  writeFileSync(
    cases,
    text.replace(/"request": "[^"]+"/, '"request": ' + JSON.stringify(replacement)),
  )
  assert.throws(() => exportFeatures(root, true), /Outdated feature map/)
  assert.equal(bytes(), original)
  exportFeatures(root)
  assert.match(bytes(), /Investigue &lt;teste&gt; &amp; &quot;exemplo&quot;/)
  assert.notEqual(bytes(), original)
  const source = join(root, 'skills/qa-revisar/SKILL.md')
  writeFileSync(
    source,
    readFileSync(source, 'utf8').replace(
      'até a sua primeira observação',
      'somente até receber a tarefa',
    ),
  )
  assert.throws(() => exportFeatures(root), /Review feature evidence.*qa-revisar/)
  assert.match(bytes(), /Geração incompleta/)
  assert.doesNotMatch(bytes(), /id="arvore"/)
})

test('new tasks appear without editing the layout and renamed curated tasks require review', (t) => {
  const root = checkout(t)
  function copySkill(name: string) {
    for (const directory of ['skills', 'evals/skills']) {
      const target = join(root, directory, name)
      cpSync(join(root, directory, 'qa-metricas'), target, { recursive: true })
      const file = join(
        target,
        directory === 'skills' ? 'contracts/capabilities.json' : 'cases.json',
      )
      writeFileSync(file, readFileSync(file, 'utf8').replaceAll('qa-metricas', name))
    }
  }
  copySkill('qa-nova')
  const expanded = buildFeatureMap(root)
  const extra = present(expanded.skills.find(({ name }) => name === 'qa-nova'))
  assert.equal(extra.area, 'Outras tarefas')
  assert.deepEqual(extra.next, ['qa-coordenar'])
  assert.match(renderFeatures(expanded), /href="#habilidade-qa-nova"/)
  for (const dir of ['skills', 'evals/skills'])
    rmSync(join(root, dir, 'qa-metricas'), { recursive: true })
  assert.throws(() => buildFeatureMap(root), /Stale feature label: qa-metricas/)
})

test('journey stages correspond to declared capabilities and all paths resolve in both directions', () => {
  const map = buildFeatureMap(repo)
  const expected = [
    ['run', 'review', 'bug', 'retest', 'automate', 'suite'],
    ['impact', 'plan', 'compare', 'suite', 'release'],
    ['product-map', 'plan', 'explore', 'evidence', 'product-map'],
  ]
  assert.equal(map.journeys.length, expected.length)
  for (const [index, journey] of map.journeys.entries()) {
    const tools = present(expected[index])
    assert.equal(journey.steps.length, tools.length)
    for (const [i, step] of journey.steps.entries()) {
      const skill = present(map.skills.find((item) => item.name === step.skill))
      assert.ok(skill.tools.includes(present(tools[i])), step.skill)
      const following = journey.steps[i + 1]
      if (following) assert.ok(skill.next.includes(following.skill))
    }
  }
  const journey = present(map.journeys[0])
  const exchange = present(map.exchanges[0])
  assert.throws(
    () => checkReferences({ ...map, journeys: [{ ...journey, alternative: 'absent' }] }),
    /Unknown feature destination/,
  )
  assert.throws(
    () => checkReferences({ ...map, exchanges: [{ ...exchange, from: 'absent' }] }),
    /Unknown feature destination/,
  )
})

test('a skill rename must update decision links even when every journey and route was updated', () => {
  const map = buildFeatureMap(repo)
  const renamed = (name: string) => (name === 'qa-reportar' ? 'qa-chamado' : name)
  const updated = {
    ...map,
    skills: map.skills.map((skill) => ({
      ...skill,
      name: renamed(skill.name),
      next: skill.next.map(renamed),
    })),
    exchanges: map.exchanges.map((row) => ({
      ...row,
      from: renamed(row.from),
      to: renamed(row.to),
    })),
    handoffs: map.handoffs.map((row) => ({ ...row, from: renamed(row.from), to: renamed(row.to) })),
    journeys: map.journeys.map((row) => ({
      ...row,
      alternative: renamed(row.alternative),
      steps: row.steps.map((step) => ({ ...step, skill: renamed(step.skill) })),
    })),
  }
  assert.throws(() => checkReferences(updated), /Unknown decision destination: qa-reportar/)
})

test('decision examples preserve the public observations and distinguish candidates from independent verdicts', () => {
  const profiles = loadCatalog(repo)
  function example(name: string, id: string) {
    const skill = present(profiles.find((profile) => profile.name === name))
    return present(skill.cases.find((item) => item.id === id))
  }
  const observation = example('qa-investigar', 'investigar-behavior')
  const review = example('qa-revisar', 'revisar-behavior')
  const source = record(observation.output)
  assert.match(String(record(observation.input).rule), /AC-4.*R\$ 5/)
  const references = record(review.input).references
  assert.ok(Array.isArray(references))
  assert.match(references.join(' '), /AC-1.*ocultar.*histórico completo/)
  assert.equal(source.status, 'candidate')
  assert.equal(record(review.output).verdict, 'inconclusive')
  const document = renderFeatures(buildFeatureMap(repo))
  for (const value of [source.expected, source.observed, 'AC-4', 'AC-1']) {
    assert.equal(typeof value, 'string')
    assert.ok(document.includes(String(value)))
  }
  assert.match(document, /outra pessoa reproduziu/)
  assert.match(document, /parecer inconclusivo, sem abrir chamado/)
})
