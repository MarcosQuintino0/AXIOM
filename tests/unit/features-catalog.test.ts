import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'

import { buildCatalog } from '../../scripts/observatory/features/catalog.js'
import type { SkillCase } from '../../scripts/observatory/types.js'
import { loadData } from '../../scripts/observatory/validation.js'
import { skillFolder } from '../../scripts/skill-sources.js'
import { descriptors } from '../../scripts/tool-catalog/descriptors.js'
import { present, record, stringValue } from '../support/fixtures.js'

const repo = fileURLToPath(new URL('../..', import.meta.url))
const registry = descriptors(repo)
const first = 'qa-synthetic-alpha'
const second = 'qa-synthetic-beta'

function profile(name: string, tools: string[]) {
  return {
    name,
    tools,
    category: 'Synthetic category',
    purpose: 'Check a synthetic receipt',
    limits: ['Use synthetic receipts only'],
    missingInput: 'Ask for the line items',
    metric: 'Check receipt totals',
  }
}

function casesFor(name: string, target: string): SkillCase[] {
  return [
    {
      id: name + '-activation',
      kind: 'activation',
      request: `Check a synthetic receipt with ${name}.`,
      expectedSkill: name,
      expectation: 'Route receipt verification.',
    },
    {
      id: name + '-handoff',
      kind: 'handoff',
      request: `Send the synthetic receipt to ${target}.`,
      expectedSkill: target,
      expectation: 'Route the follow-up request.',
    },
    {
      id: name + '-behavior',
      kind: 'behavior',
      request: 'Check a receipt with empty line items.',
      expectedSkill: name,
      expectation: 'Record the empty list.',
      input: { state: 'empty' },
      output: { state: 'empty' },
    },
  ]
}

const contract = {
  type: 'object',
  required: ['state'],
  additionalProperties: false,
  properties: { state: { type: 'string' } },
}

function profilePath(name: string) {
  return `skills/${name}/contracts/capabilities.json`
}

function casesPath(name: string) {
  return `evals/skills/${name}/cases.json`
}

function fixture(context: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-features-catalog-'))
  context.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))

  function path(name: string) {
    const file = join(root, name)
    mkdirSync(dirname(file), { recursive: true })
    return file
  }

  function json(name: string, data: unknown) {
    writeFileSync(path(name), JSON.stringify(data))
  }

  function installSkill(name: string, target: string, tools = ['run']) {
    writeFileSync(path(`skills/${name}/SKILL.md`), `# ${name}\n\nCheck a synthetic receipt.`)
    json(profilePath(name), profile(name, tools))
    json(`skills/${name}/contracts/input.schema.json`, contract)
    json(`skills/${name}/contracts/output.schema.json`, contract)
    json(casesPath(name), casesFor(name, target))
  }

  for (const file of [
    'package.json',
    'src/cli.ts',
    'src/cli/workspace.ts',
    'src/modules/lifecycle-regression.ts',
    ...registry.filter((tool) => tool.kind === 'module').map((tool) => `src/tools/${tool.id}.ts`),
  ]) {
    copyFileSync(join(repo, file), path(file))
  }
  json('quality/tools.json', { schema: 1, tools: registry })
  installSkill(first, second)
  installSkill(second, first)
  return { load: () => buildCatalog(root), installSkill, path, json }
}

test('the current skills, tools, activation examples and handoffs match the declared sources', () => {
  const catalog = buildCatalog(repo)
  assert.deepEqual(
    catalog.skills.map((skill) => skill.name),
    ['skills', 'engineering-skills']
      .flatMap((base) =>
        readdirSync(join(repo, base), { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => entry.name),
      )
      .sort(),
  )
  assert.deepEqual(
    catalog.tools,
    registry.map((tool) => tool.id),
  )
  assert.deepEqual(
    catalog.externalTools,
    registry.filter((tool) => tool.kind === 'external').map((tool) => tool.id),
  )
  for (const skill of catalog.skills) {
    const { metric: _metric, ...declared } = record(
      loadData(join(skillFolder(repo, skill.name), 'contracts', 'capabilities.json')),
    )
    const raw = loadData(join(repo, casesPath(skill.name)))
    assert.ok(Array.isArray(raw))
    const cases = raw
      .map(record)
      .toSorted((left, right) => stringValue(left.id).localeCompare(stringValue(right.id), 'en'))
    assert.deepEqual(skill, {
      ...declared,
      example: present(cases.find((entry) => entry.kind === 'activation')).request,
    })
    assert.deepEqual(
      catalog.handoffs.filter((entry) => entry.from === skill.name),
      cases
        .filter((entry) => entry.kind === 'handoff')
        .map((entry) => ({
          from: skill.name,
          to: entry.expectedSkill,
          example: entry.request,
        })),
    )
  }
  assert.deepEqual(buildCatalog(repo), catalog)
})

test('a new skill is included and a rename requires updating both its route and case directory', (context) => {
  const { load, installSkill, path, json } = fixture(context)
  const old = 'qa-synthetic-old'
  const updated = 'qa-synthetic-renamed'
  assert.deepEqual(
    load().skills.map((skill) => skill.name),
    [first, second],
  )

  installSkill(old, first)
  json(casesPath(second), casesFor(second, old))
  assert.equal(load().skills.length, 3)
  assert.deepEqual(
    load().handoffs.map(({ from, to }) => [from, to]),
    [
      [first, second],
      [second, old],
      [old, first],
    ],
  )

  rmSync(path(`skills/${old}`), { recursive: true, force: true })
  installSkill(updated, first)
  assert.throws(load, new RegExp(`Unexpected routing for ${second}/`))
  json(casesPath(second), casesFor(second, updated))
  assert.throws(load, new RegExp(`cases without a capability profile: ${old}`))
  rmSync(path(`evals/skills/${old}`), { recursive: true, force: true })
  assert.deepEqual(
    load().skills.map((skill) => skill.name),
    [first, second, updated],
  )
  assert.deepEqual(
    load().handoffs.map(({ from, to }) => [from, to]),
    [
      [first, second],
      [second, updated],
      [updated, first],
    ],
  )

  rmSync(path(`skills/${updated}`), { recursive: true, force: true })
  rmSync(path(`evals/skills/${updated}`), { recursive: true, force: true })
  assert.throws(load, new RegExp(`Unexpected routing for ${second}/`))
  json(casesPath(second), casesFor(second, first))
  assert.deepEqual(
    load().skills.map((skill) => skill.name),
    [first, second],
  )
})

test('adding, renaming and removing a tool updates the catalog when references agree', (context) => {
  const { load, json, path } = fixture(context)
  const initial = load()
  const external = present(registry.find((tool) => tool.kind === 'external'))
  const old = 'synthetic-old'
  const updated = 'synthetic-renamed'
  json(`quality/tools/${old}.json`, { ...external, id: old, example: old })
  json(profilePath(first), profile(first, ['run', old]))
  const added = load()
  assert.equal(added.tools.length, initial.tools.length + 1)
  assert.ok(added.tools.includes(old))
  assert.ok(added.externalTools.includes(old))
  assert.deepEqual(added.skills[0]?.tools, ['run', old])

  rmSync(path(`quality/tools/${old}.json`))
  json(`quality/tools/${updated}.json`, { ...external, id: updated, example: updated })
  assert.throws(load, new RegExp(`Unknown tool ${old} in ${first}`))
  json(profilePath(first), profile(first, ['run', updated]))
  const renamed = load()
  assert.equal(renamed.tools.length, added.tools.length)
  assert.ok(!renamed.tools.includes(old))
  assert.ok(renamed.tools.includes(updated))
  assert.ok(renamed.externalTools.includes(updated))
  assert.deepEqual(renamed.skills[0]?.tools, ['run', updated])

  rmSync(path(`quality/tools/${updated}.json`))
  assert.throws(load, new RegExp(`Unknown tool ${updated} in ${first}`))
  json(profilePath(first), profile(first, ['run']))
  assert.deepEqual(load(), initial)
})

test('incomplete profiles, examples, instruction files and tool implementations fail the build', (context) => {
  const { load, path, json } = fixture(context)
  json(profilePath(first), { ...profile(first, ['run']), missingInput: ' ' })
  assert.throws(load, /capabilities\.json.*missingInput/)
  json(profilePath(first), profile(first, ['run']))
  json(
    casesPath(first),
    casesFor(first, second).filter((entry) => entry.kind !== 'activation'),
  )
  assert.throws(load, /missing case category.*cases\.json/)
  json(
    casesPath(first),
    casesFor(first, second).map((entry) =>
      entry.kind === 'behavior' ? { ...entry, output: { unexpected: 'empty' } } : entry,
    ),
  )
  assert.throws(load, /output\.schema\.json.*behavior/)
  json(casesPath(first), casesFor(first, second))
  const instructions = path(`skills/${first}/SKILL.md`)
  rmSync(instructions)
  assert.throws(load, /ENOENT.*SKILL\.md/)
  writeFileSync(instructions, '   ')
  assert.throws(load, /Empty skill instructions/)
  writeFileSync(instructions, '# Synthetic skill')
  writeFileSync(path('quality/tools/malformed.json'), '{')
  assert.throws(load, /Cannot read JSON.*malformed\.json/)
  rmSync(path('quality/tools/malformed.json'))
  const existing = present(registry.find((tool) => tool.kind === 'module'))
  rmSync(path(`src/tools/${existing.id}.ts`))
  assert.throws(load, /ENOENT.*src[\\/]tools/)
})

test('updated sources replace earlier example text and the output is independent of case order', (context) => {
  const { load, json } = fixture(context)
  const previous = load()
  const cases = casesFor(first, second)
  const activation = present(cases.find((entry) => entry.kind === 'activation'))
  cases.push({ ...activation, id: 'a-first-example', request: 'Updated synthetic request.' })
  json(casesPath(first), cases)
  json(profilePath(first), { ...profile(first, ['run']), purpose: 'Updated synthetic objective' })
  const current = load()
  assert.equal(current.skills[0]?.name, first)
  assert.equal(current.skills[0]?.example, 'Updated synthetic request.')
  assert.equal(current.skills[0]?.purpose, 'Updated synthetic objective')
  assert.notDeepEqual(current, previous)
  json(casesPath(first), cases.toReversed())
  assert.deepEqual(load(), current)
})
