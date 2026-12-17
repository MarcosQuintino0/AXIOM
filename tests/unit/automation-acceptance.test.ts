import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs, {
  linkSync,
  mkdirSync,
  mkdtempSync,
  type Mode,
  type OpenMode,
  type PathLike,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { planAutomation } from '../../src/modules/automation/decision/index.js'
import { checkAcceptance } from '../../src/modules/automation/project/acceptance.js'

const scenarioToken = 'scenario1-' + 'a'.repeat(64)
const otherToken = 'scenario1-' + 'b'.repeat(64)
const filename = `${scenarioToken}.json`
const accepted = {
  schema: 1,
  scenarioToken,
  source: 'docs/orders.md#delivery',
  revision: 'v1',
  reviewer: 'business-owner',
  expected: 5,
}
const required = { decision: 'blocked', reason: 'acceptance-required' }
const invalid = { decision: 'blocked', reason: 'invalid-acceptance' }
const disagrees = { decision: 'clarify', reason: 'acceptance-disagrees' }

function approve(
  expected: string | number | boolean | null,
  layer = 'backend',
  expectedOrigin?: 'derived',
) {
  const approval = planAutomation({
    id: 'QUOTE-01',
    product: 'demo-store',
    layer,
    subject: 'shipping.cost',
    criterion: 'QUOTE-RULE',
    revision: accepted.revision,
    value: 'recurring',
    authorization: 'lab',
    feasibility: 'repeatable',
    sources: [
      {
        kind: 'contract',
        ref: accepted.source,
        revision: accepted.revision,
        status: 'approved',
        reviewer: 'contract-reviewer',
        expected,
        ...(expectedOrigin && { expectedOrigin }),
      },
    ],
  })
  assert.equal(approval.decision, 'automate')
  return approval
}

function fixture(context: TestContext) {
  const base = mkdtempSync(join(realpathSync(tmpdir()), 'qa-acceptance-'))
  context.after(() => rmSync(base, { recursive: true, force: true }))
  const project = join(base, 'qa-project')
  const directory = join(project, 'docs', 'acceptance')
  const file = join(directory, filename)
  mkdirSync(project)
  return { base, project, directory, file }
}

function matches(bytes: string | Buffer) {
  return {
    decision: 'automate',
    reason: 'acceptance-matches',
    acceptanceHash: createHash('sha256').update(bytes).digest('hex'),
  }
}

test('requires the exact scenario file and leaves the project untouched when it is absent', (context) => {
  const { base, project, directory } = fixture(context)
  const approval = approve(5)
  writeFileSync(join(base, filename), JSON.stringify(accepted))

  assert.deepEqual(checkAcceptance(project, scenarioToken, approval), required)
  assert.deepEqual(readdirSync(project), [])

  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, `${otherToken}.json`), JSON.stringify(accepted))
  assert.deepEqual(checkAcceptance(project, scenarioToken, approval), required)
  assert.deepEqual(readdirSync(directory), [`${otherToken}.json`])
})

test('confirms typed scalar values and hashes the original bytes without exposing the expectation', (context) => {
  const { project, directory, file } = fixture(context)
  mkdirSync(directory, { recursive: true })

  for (const expected of [5, 0, false, '', null, 'R$ 5,00: "taxa" \\ envio']) {
    const approval = approve(expected)
    const bytes = Buffer.from(JSON.stringify({ ...accepted, expected }, null, 2) + '\r\n')
    writeFileSync(file, bytes)

    assert.deepEqual(checkAcceptance(project, scenarioToken, approval), matches(bytes))
    assert.deepEqual(readFileSync(file), bytes)
    assert.deepEqual(readdirSync(directory), [filename])
  }
})

test('asks for clarification on a different value or type without revealing either value', (context) => {
  const { project, directory, file } = fixture(context)
  mkdirSync(directory, { recursive: true })
  const approval = approve(5)

  for (const expected of [7, '5', true, null]) {
    writeFileSync(file, JSON.stringify({ ...accepted, expected }))
    assert.deepEqual(checkAcceptance(project, scenarioToken, approval), disagrees)
  }
})

test('rejects shape, metadata and value errors before comparing the expectation', async (context) => {
  const { project, directory, file } = fixture(context)
  mkdirSync(directory, { recursive: true })
  const approval = approve(5)
  const cases: [string, unknown][] = [
    ['different schema', { ...accepted, schema: '1' }],
    ['different scenario', { ...accepted, scenarioToken: otherToken }],
    ['different source', { ...accepted, source: accepted.source.toUpperCase() }],
    ['different revision', { ...accepted, revision: 'v2' }],
    ['missing reviewer', { ...accepted, reviewer: undefined }],
    ['invalid reviewer', { ...accepted, reviewer: false }],
    ['blank reviewer', { ...accepted, reviewer: ' \t\r\n' }],
    ['missing expectation', { ...accepted, expected: undefined }],
    ['array expectation', { ...accepted, expected: [5] }],
    ['object expectation', { ...accepted, expected: { value: 5 } }],
    ['extra field', { ...accepted, status: 'approved' }],
    ['array record', [accepted]],
  ]

  for (const [name, content] of cases) {
    await context.test(name, () => {
      writeFileSync(file, JSON.stringify(content))
      assert.deepEqual(checkAcceptance(project, scenarioToken, approval), invalid)
    })
  }
})

test('a nullable approval still requires an explicit value and a frontend acceptance rejects null', (context) => {
  const { project, directory, file } = fixture(context)
  mkdirSync(directory, { recursive: true })
  const nullable = approve(null)
  writeFileSync(file, JSON.stringify({ ...accepted, expected: undefined }))
  assert.deepEqual(checkAcceptance(project, scenarioToken, nullable), invalid)
  writeFileSync(file, JSON.stringify({ ...accepted, expected: 'null' }))
  assert.deepEqual(checkAcceptance(project, scenarioToken, nullable), disagrees)
  writeFileSync(file, JSON.stringify({ ...accepted, expected: null }))
  assert.deepEqual(
    checkAcceptance(project, scenarioToken, approve('Visible text', 'frontend')),
    invalid,
  )
})

test('rejects ambiguous JSON, malformed bytes, and files exceeding the read limit', (context) => {
  const { project, directory, file } = fixture(context)
  mkdirSync(directory, { recursive: true })
  const approval = approve(5)
  const valid = JSON.stringify(accepted)
  const contents = [
    '',
    '{',
    valid.replace('"expected":5', '"expected":1e309'),
    valid.replace('"expected":5', '"ex\\u0070ected":999,"expected":5'),
    Buffer.from(valid.replace('business-owner', 'business-ÿowner'), 'latin1'),
  ]

  for (const bytes of contents) {
    writeFileSync(file, bytes)
    assert.deepEqual(checkAcceptance(project, scenarioToken, approval), invalid)
  }

  writeFileSync(file, valid)
  truncateSync(file, 16 * 1024 * 1024 + 1)
  assert.deepEqual(checkAcceptance(project, scenarioToken, approval), invalid)
})

test('rejects values that cannot be scenario tokens', (context) => {
  const { project } = fixture(context)
  const approval = approve(5)
  for (const token of [
    '../other',
    '..\\other',
    `${scenarioToken}:other`,
    scenarioToken.toUpperCase(),
    `${scenarioToken}\n`,
  ]) {
    assert.deepEqual(checkAcceptance(project, token, approval), invalid)
  }
})

test('rejects aliased projects and directories even when the target contains a match', (context) => {
  const { base, project } = fixture(context)
  const approval = approve(5)
  const other = join(base, 'other')
  const docs = join(other, 'docs')
  const alias = join(base, 'alias')
  const bytes = JSON.stringify(accepted)
  mkdirSync(join(docs, 'acceptance'), { recursive: true })
  writeFileSync(join(docs, 'acceptance', filename), bytes)
  symlinkSync(docs, join(project, 'docs'), 'junction')
  symlinkSync(other, alias, 'junction')

  assert.deepEqual(checkAcceptance(other, scenarioToken, approval), matches(bytes))
  assert.deepEqual(checkAcceptance(project, scenarioToken, approval), invalid)
  assert.deepEqual(checkAcceptance(alias, scenarioToken, approval), invalid)
})

test('rejects hard-linked files and directories at the requested file path', (context) => {
  const { base, project, directory, file } = fixture(context)
  const approval = approve(5)
  const other = join(base, 'copy.json')
  mkdirSync(directory, { recursive: true })
  writeFileSync(other, JSON.stringify(accepted))
  linkSync(other, file)

  assert.deepEqual(checkAcceptance(project, scenarioToken, approval), invalid)

  rmSync(file)
  mkdirSync(file)
  assert.deepEqual(checkAcceptance(project, scenarioToken, approval), invalid)
})

test('reports receipt issues without exposing their paths, bytes or metadata', (context) => {
  const { project, directory, file } = fixture(context)
  const diagnose = (token = scenarioToken) =>
    checkAcceptance(project, token, approve(5), { diagnostics: true })
  const correction = join(directory, scenarioToken + '.correction.json')
  assert.deepEqual(diagnose(), required)
  assert.deepEqual(diagnose(otherToken + '.json'), {
    ...invalid,
    acceptanceIssue: { category: 'invalid-request' },
  })

  mkdirSync(directory, { recursive: true })
  writeFileSync(correction, '{}')
  assert.deepEqual(diagnose(), {
    ...invalid,
    acceptanceIssue: { category: 'invalid-correction', artifact: 'correction' },
  })
  rmSync(correction)

  mkdirSync(file)
  assert.deepEqual(diagnose(), {
    ...invalid,
    acceptanceIssue: { category: 'file-unreadable', artifact: 'original' },
  })
  rmSync(file, { recursive: true })

  writeFileSync(file, '{"reviewer": "private-name", "expected":')
  assert.deepEqual(diagnose(), {
    ...invalid,
    acceptanceIssue: { category: 'invalid-content', artifact: 'original' },
  })

  writeFileSync(file, JSON.stringify({ ...accepted, source: 'private-source', expected: 17 }))
  assert.deepEqual(diagnose(), {
    ...invalid,
    acceptanceIssue: { category: 'scope-mismatch', artifact: 'original' },
  })
})

test('diagnoses a stale correction hash without returning review content or changing the receipts', (context) => {
  const { project, directory, file } = fixture(context)
  mkdirSync(directory, { recursive: true })
  const original = JSON.stringify({ ...accepted, expected: 7 })
  writeFileSync(file, original)
  const approval = approve(5, 'backend', 'derived')
  const sidecar = join(directory, scenarioToken + '.correction.json')
  const receipt = {
    schema: 1,
    scenarioToken,
    source: accepted.source,
    revision: accepted.revision,
    acceptanceHash: matches(original).acceptanceHash,
    independent: { reviewer: 'independent', expected: 5, rationale: 'Recomputed the rate.' },
    correction: { reviewer: accepted.reviewer, expected: 5, rationale: 'Corrected the rate.' },
  }
  const diagnose = () => checkAcceptance(project, scenarioToken, approval, { diagnostics: true })
  const current = JSON.stringify(receipt)
  writeFileSync(sidecar, current)
  assert.deepEqual(diagnose(), {
    ...matches(original),
    correctionHash: matches(current).acceptanceHash,
  })

  const stale = JSON.stringify({ ...receipt, acceptanceHash: 'f'.repeat(64) })
  writeFileSync(sidecar, stale)
  assert.deepEqual(diagnose(), {
    ...invalid,
    acceptanceIssue: { category: 'scope-mismatch', artifact: 'correction' },
  })
  assert.equal(readFileSync(file, 'utf8'), original)
  assert.equal(readFileSync(sidecar, 'utf8'), stale)
})

test('distinguishes a read failure from a receipt changed during the read', (context) => {
  const { project, directory, file } = fixture(context)
  mkdirSync(directory, { recursive: true })
  writeFileSync(file, JSON.stringify(accepted))
  const approval = approve(5)
  const openFile = fs.openSync
  let changeReceipt = false
  const mock = context.mock.method(
    fs,
    'openSync',
    (path: PathLike, flags: OpenMode, mode?: Mode | null) => {
      if (path === file && flags === 'r') {
        if (!changeReceipt) throw new Error('Synthetic filesystem detail to keep private')
        truncateSync(file, 0)
      }
      return openFile(path, flags, mode)
    },
  )
  syncBuiltinESMExports()
  try {
    assert.deepEqual(checkAcceptance(project, scenarioToken, approval, { diagnostics: true }), {
      ...invalid,
      acceptanceIssue: { category: 'file-unreadable', artifact: 'original' },
    })
    changeReceipt = true
    assert.deepEqual(checkAcceptance(project, scenarioToken, approval, { diagnostics: true }), {
      ...invalid,
      acceptanceIssue: { category: 'file-changed', artifact: 'original' },
    })
  } finally {
    mock.mock.restore()
    syncBuiltinESMExports()
  }
  assert.equal(readFileSync(file).length, 0)
})
