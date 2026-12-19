import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'

import { checkArchitecture } from '../../scripts/architecture.js'
import {
  capabilityGate,
  INDEX_PATH,
  parseDeclaration,
} from '../../scripts/engineering/capabilities.js'
import { readReceipts } from './fixtures/receipt-reader/adapter.js'

const project = fileURLToPath(new URL('../../', import.meta.url))
const example = fileURLToPath(new URL('./fixtures/receipt-reader/', import.meta.url))
const policy = readFileSync(join(project, 'quality/architecture-policy.json'), 'utf8')

function declaration(id: string, extra: Record<string, unknown> = {}) {
  return JSON.stringify({
    id,
    version: '1.0.0',
    purpose: 'Synthetic capability ' + id,
    inputs: ['synthetic input'],
    outputs: ['synthetic output'],
    uses: ['core'],
    dependsOn: [],
    permissions: ['read-qa-area'],
    cost: 'low',
    ...extra,
  })
}

function fixture(context: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'qa-capabilities-'))
  context.after(() => rmSync(root, { recursive: true, force: true }))
  write(root, { 'quality/architecture-policy.json': policy, ...files })
  return root
}

function write(root: string, files: Record<string, string>) {
  for (const [name, content] of Object.entries(files)) {
    const path = join(root, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content)
  }
}

const baseline = {
  'src/core/clock.ts': 'export const now = () => 0',
  'src/modules/alpha/capability.json': declaration('alpha'),
  'src/modules/alpha/index.ts': "export { now } from '../../core/clock.js'",
}

function codes(root: string) {
  return capabilityGate(root).issues.map(({ code, file }) => ({ code, file }))
}

test('the checkout index matches every module-owned declaration', () => {
  const review = capabilityGate(project)
  assert.deepEqual(review.issues, [])
  const owners = review.entries.map((entry) => entry.owner)
  const directory = join(project, 'src/modules')
  const declarations = readdirSync(directory, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.split(/[\\/]/).at(-1) === 'capability.json')
    .map((file) => 'modules/' + dirname(file).replaceAll('\\', '/'))
  assert.deepEqual(owners.toSorted(), declarations.toSorted())
  assert.deepEqual(
    owners.filter((owner) => ['modules/coverage-review', 'modules/evidence-trace'].includes(owner)),
    ['modules/coverage-review', 'modules/evidence-trace'],
  )
})

test('discovers a disposable extension and restores the index after removing it', (context) => {
  const root = fixture(context, baseline)
  assert.deepEqual(capabilityGate(root, true).issues, [])
  const before = readFileSync(join(root, INDEX_PATH), 'utf8')

  write(root, {
    'src/modules/receipt-reader/capability.json': readFileSync(
      join(example, 'capability.json'),
      'utf8',
    ),
    'src/modules/receipt-reader/adapter.ts': readFileSync(join(example, 'adapter.ts'), 'utf8'),
  })
  assert.deepEqual(codes(root), [{ code: 'capability-index', file: '../' + INDEX_PATH }])
  const added = capabilityGate(root, true)
  assert.deepEqual(added.issues, [])
  assert.deepEqual(
    added.entries.map((entry) => entry.id),
    ['alpha', 'receipt-reader'],
  )
  assert.deepEqual(checkArchitecture(join(root, 'src')), [])

  rmSync(join(root, 'src/modules/receipt-reader'), { recursive: true })
  assert.deepEqual(capabilityGate(root, true).issues, [])
  assert.equal(readFileSync(join(root, INDEX_PATH), 'utf8'), before)
})

test('rejects duplicate ids, unknown references and dependency cycles', (context) => {
  const root = fixture(context, {
    ...baseline,
    'src/modules/beta/capability.json': declaration('alpha'),
    'src/modules/gamma/capability.json': declaration('gamma', { dependsOn: ['missing', 'delta'] }),
    'src/modules/delta/capability.json': declaration('delta', { dependsOn: ['gamma'] }),
  })
  assert.deepEqual(codes(root), [
    { code: 'capability-duplicate', file: 'modules/beta/capability.json' },
    { code: 'capability-reference', file: 'modules/gamma/capability.json' },
    { code: 'capability-cycle', file: 'modules/delta/capability.json' },
    { code: 'capability-index', file: '../' + INDEX_PATH },
  ])
})

test('rejects forbidden layers, undeclared imports and evaluation code in the runtime', (context) => {
  const root = fixture(context, {
    ...baseline,
    'src/tools/probe.ts': 'export const probe = 1',
    'src/modules/alpha/capability.json': declaration('alpha', { uses: ['core', 'cli'] }),
    'src/modules/alpha/run.ts': "export { probe } from '../../tools/probe.js'",
    'src/modules/alpha/gate.ts': "import '../../../scripts/engineering/policy.js'",
  })
  assert.deepEqual(
    codes(root).filter(({ code }) => code !== 'capability-index'),
    [
      { code: 'capability-boundary', file: 'modules/alpha/capability.json' },
      { code: 'capability-undeclared', file: 'modules/alpha/capability.json' },
    ],
  )
  assert.deepEqual(
    checkArchitecture(join(root, 'src')).map(({ code, file }) => ({ code, file })),
    [{ code: 'evaluation', file: 'modules/alpha/gate.ts' }],
  )
})

test('never writes an index while a declaration is invalid', (context) => {
  const root = fixture(context, { 'src/modules/broken/capability.json': '{ not json' })
  const review = capabilityGate(root, true)
  assert.deepEqual(
    review.issues.map(({ code }) => code),
    ['capability-invalid', 'capability-index'],
  )
  assert.equal(existsSync(join(root, INDEX_PATH)), false)
})

test('an empty source tree yields an empty but valid index', (context) => {
  const root = fixture(context, { 'src/core/clock.ts': 'export const now = () => 0' })
  assert.deepEqual(capabilityGate(root, true).issues, [])
  assert.deepEqual(capabilityGate(root).entries, [])
})

test('validates each declaration field at the boundary', () => {
  const valid: unknown = JSON.parse(declaration('alpha'))
  assert.equal(typeof parseDeclaration(valid, 'modules/alpha'), 'object')
  const cases: [Record<string, unknown>, RegExp][] = [
    [{ owner: 'modules/other' }, /unknown field owner/],
    [{ id: 'Alpha' }, /id/],
    [{ version: '1.0' }, /version/],
    [{ purpose: ' ' }, /purpose/],
    [{ cost: 'free' }, /cost/],
    [{ inputs: [] }, /inputs/],
    [{ outputs: ['x', 'x'] }, /outputs/],
    [{ uses: ['Core'] }, /uses/],
    [{ dependsOn: 'alpha' }, /dependsOn/],
    [{ permissions: ['write-product'] }, /permissions/],
  ]
  for (const [change, message] of cases) {
    const value: unknown = JSON.parse(declaration('alpha', change))
    assert.match(String(parseDeclaration(value, 'modules/alpha')), message)
  }
  assert.equal(parseDeclaration([], 'modules/alpha'), 'declaration must be an object')
})

test('the example adapter validates receipts without deciding coverage', () => {
  const scope = { product: 'demo', delivery: 'd2', attempt: 'a1' }
  const receipt = { ...scope, state: 'passed', proof: 'proofs/a1.json' }
  const read = readReceipts(scope, [receipt, { ...receipt }])
  assert.deepEqual(read, { records: [{ state: 'passed', proof: 'proofs/a1.json' }], gaps: [] })
  assert.equal('covered' in read, false)
  assert.deepEqual(readReceipts(scope, []), { records: [], gaps: ['receipt missing for a1'] })
  assert.throws(() => readReceipts(scope, [{ ...receipt, delivery: 'd1' }]), /another delivery/)
  assert.throws(() => readReceipts(scope, [receipt, { ...receipt, state: 'failed' }]), /Conflict/)
  assert.throws(() => readReceipts(scope, [{ ...receipt, state: 'skipped' }]), /state/)
  assert.throws(() => readReceipts(scope, [{ ...receipt, proof: '' }]), /proof/)
  assert.throws(() => readReceipts(scope, [null]), /object/)
})
