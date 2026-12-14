import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'

import { readContracts } from '../../scripts/documentation/contracts.js'
import { verifyExamples } from '../../scripts/documentation/examples.js'
import { checkPages } from '../../scripts/documentation/markdown.js'
import { reference, referencePath, verifyReference } from '../../scripts/documentation/reference.js'

const root = fileURLToPath(new URL('../../', import.meta.url))
const contracts = readContracts(root)
function workspace(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'qa-markdown-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, dirname(referencePath)), { recursive: true })
  return dir
}

test('the published reference agrees with both dispatchers and the exported regression API', () => {
  const expected = reference(contracts)
  assert.ok(contracts.workspace.includes('dispatch'))
  assert.ok(contracts.standalone.includes('--version'))
  assert.ok(contracts.regression.includes('baseUrl: string'))
  assert.match(expected, /qa-intelligence\/regression/)
  assert.match(expected, /## Escopo experimental/)
  verifyReference(root, expected)
  assert.deepEqual(checkPages(root, contracts).issues, [])
})

test('the distributed CLI executes every documented synthetic argument list without a product', () => {
  assert.equal(verifyExamples(root, contracts), 8)
})

test('new or removed commands require operator guidance to be synchronized', () => {
  const added = structuredClone(contracts)
  added.workspace.push('example')
  added.commands.add('example')
  assert.throws(() => reference(added), /Missing usage for example/)
  const removed = structuredClone(contracts)
  removed.commands.delete('read')
  assert.throws(() => reference(removed), /Obsolete command descriptions: read/)
})

test('the check rejects an edited example but accepts equivalent Windows line endings', (t) => {
  const dir = workspace(t)
  const expected = reference(contracts)
  const target = join(dir, referencePath)
  writeFileSync(target, expected.replaceAll('\n', '\r\n'))
  verifyReference(dir, expected)
  const changed = expected.replace('"maxRuns": 2', '"maxRuns": 4')
  assert.notEqual(changed, expected)
  writeFileSync(target, changed)
  assert.throws(() => verifyReference(dir, expected), /Outdated .*docs:generate/)
})

test('the local link check resolves headings, repeated titles and references, without contacting external links', (t) => {
  const dir = workspace(t)
  writeFileSync(join(dir, 'docs', 'alvo.md'), '# Seção local\n\n## Seção local\n')
  writeFileSync(
    join(dir, 'README.md'),
    [
      '[título][alvo]',
      '[outro](docs/alvo.md#seção-local-1)',
      '[web](https://example.invalid/doc)',
      '[errado](docs/Alvo.md)',
      '[seção](docs/alvo.md#inexistente)',
      '![ausente](docs/img.png)',
      '`[código](outra.md)`',
      '',
      '[alvo]: docs/alvo.md#se%C3%A7%C3%A3o-local',
    ].join('\n'),
  )
  const result = checkPages(dir, contracts)
  assert.equal(result.links, 6)
  assert.equal(result.issues.length, 3)
  assert.match(result.issues.join('\n'), /docs\/Alvo.md/)
  assert.match(result.issues.join('\n'), /#inexistente/)
  assert.match(result.issues.join('\n'), /img.png/)
})

test('silent npm scripts still validate the script name and CLI command', (t) => {
  const dir = workspace(t)
  const file = join(dir, 'README.md')
  writeFileSync(
    file,
    [
      '`npm run --silent qa -- status`',
      '`npm run --silent unknown`',
      '`npm run --silent qa -- missingCommand`',
    ].join('\n'),
  )
  const { issues } = checkPages(dir, contracts)
  assert.equal(issues.length, 2)
  assert.match(issues.join('\n'), /Unknown npm script: unknown/)
  assert.match(issues.join('\n'), /missingCommand/)
})

test('unsupported instructions and malformed examples fail without executing Markdown', (t) => {
  const dir = workspace(t)
  const skill = join(dir, 'skills', 'qa-synthetic')
  mkdirSync(skill, { recursive: true })
  const marker = join(dir, 'unexpected')
  writeFileSync(
    join(skill, 'SKILL.md'),
    [
      '`qa absent`',
      '`npm run absent:script`',
      '`npm run qa -- absentNpm`',
      '`actions api,assert`',
      '`qa actions assert,absentAction`',
      '`node src/cli.mjs --root`',
      '```powershell',
      'node src/cli.mjs --root "QA examples" absentNode',
      'node src/cli.mjs --root "QA examples" status',
      "node -e \"require('node:fs').writeFileSync(process.argv[1],'test')\" \"" + marker + '"',
      '```',
      '```json',
      '{"bad":}',
      '```',
    ].join('\n'),
  )
  const result = checkPages(dir, contracts)
  assert.equal(existsSync(marker), false)
  assert.equal(result.issues.length, 7)
  for (const reason of [
    'absent',
    'absent:script',
    'absentNpm',
    'absentNode',
    'assert,absentAction',
    'Missing --root directory',
    'Invalid JSON example',
  ]) {
    assert.ok(result.issues.some((line) => line.includes('SKILL.md:') && line.endsWith(reason)))
  }
})

test('links to local reports outside the checked page set must have a matching heading', (t) => {
  const dir = workspace(t)
  mkdirSync(join(dir, 'evals', 'results'), { recursive: true })
  writeFileSync(join(dir, 'evals', 'results', 'example.md'), '# Results')
  writeFileSync(
    join(dir, 'README.md'),
    '[ok](evals/results/example.md#results) [missing](evals/results/example.md#other)',
  )
  const result = checkPages(dir, contracts)
  assert.equal(result.links, 2)
  assert.equal(result.issues.length, 1)
  assert.match(result.issues[0] ?? '', /Unknown heading: .*#other/)
})

test('a Markdown file with mixed encodings cannot silently replace accented characters', (t) => {
  const dir = workspace(t)
  writeFileSync(join(dir, 'README.md'), Buffer.from([35, 32, 0xc3, 0x81, 10, 0xe0, 32]))
  assert.throws(() => checkPages(dir, contracts), /Invalid UTF-8 in .*README.md/)
})
