import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import { isRecord } from '../../../contracts/record.js'
import { digest } from '../../../core/shared/hash.js'
import { CAPTURE_MODEL } from '../api/capture/index.js'
import { DATA_INDEX } from './api-data.js'
import type { Check } from './approval.js'
import { approvalPaths, proofBytes, verifyApproval } from './approval.js'
import type { SnapshotEntry } from './files.js'
import { atomicBytes, copySnapshot, decode, ensureStateDirectory, snapshot } from './files.js'
import { assertRecovered, promote } from './journal.js'
import type { PlanReference, Preview } from './plan.js'
import { previewProject, revalidate } from './plan.js'
import type { Profile, Version } from './release.js'
import {
  API_RUNNER_CAPTURE_VERSION,
  API_UNIQUE_ATTEMPT_VERSION,
  hasApiData,
  hasReportSchema,
  LINT,
  REPORT,
  SCHEMA,
  serialize,
  STATE_DIR,
} from './release.js'

const RECEIPT = STATE_DIR + '/rehearsal.json'

const SMOKE = [
  "import assert from 'node:assert/strict'",
  "import { readFileSync } from 'node:fs'",
  `import config from './${LINT}'`,
  `import { automationReport } from './${REPORT}'`,
  'const [profile, version, ...checks] = process.argv.slice(1)',
  'assert.equal(config[0].linterOptions.noInlineConfig, true)',
  "assert.equal(config[0].rules['no-debugger'], 'error')",
  "assert.deepEqual(config[0].rules.eqeqeq, ['error', 'always'])",
  "assert.equal(config[0].rules['no-constant-binary-expression'], version === '1.0.0' ? undefined : 'error')",
  "const attempts = [{id:'demo',attempt:1,status:'failed'},{id:'demo',attempt:2,status:'passed'}]",
  'const report = automationReport(attempts)',
  'assert.deepEqual(report, {schema:1,profile,toolkitVersion:version,attempts})',
  "const configured = automationReport(attempts, {label:'configured'})",
  "assert.deepEqual(configured, {...report,label:'configured'})",
  "const adapted = automationReport(attempts, {label:'configured',customizeLabel:(label,scope) => label + ':' + scope})",
  "assert.deepEqual(adapted, {...report,label:'configured:' + profile})",
  "if (checks.includes('api-data-lifecycle')) {",
  `  const data = await import('./${DATA_INDEX}')`,
  "  for (const name of ['openDataJournal', 'prepareData', 'recoverData', 'observeCleanup']) assert.equal(typeof data[name], 'function')",
  '}',
  "if (checks.includes('api-capture-runner-phase')) {",
  `  const { phases } = await import('./${CAPTURE_MODEL}')`,
  "  assert.deepEqual(phases, ['preparation', 'transport', 'readback', 'runner', 'cleanup'])",
  '}',
  "if (checks.includes('report-schema')) {",
  `  const schema = JSON.parse(readFileSync('./${SCHEMA}', 'utf8'))`,
  "  assert.equal(schema.type, 'object')",
  '  assert.deepEqual(schema.required, Object.keys(report))',
  '  assert.equal(schema.properties.schema.const, report.schema)',
  '  assert.equal(schema.properties.profile.const, report.profile)',
  '  assert.equal(schema.properties.toolkitVersion.const, report.toolkitVersion)',
  "  assert.deepEqual(schema.properties.label, {type:'string'})",
  '  const attempt = schema.properties.attempts',
  "  assert.equal(attempt.type, 'array')",
  "  assert.equal(attempt.items.type, 'object')",
  '  assert.deepEqual(attempt.items.required, Object.keys(attempts[0]))',
  '  assert.deepEqual(attempt.items.properties, {',
  "    id:{type:'string'},attempt:{type:'integer',minimum:1},status:{enum:['passed','failed','skipped']}",
  '  })',
  '}',
].join('\n')

function verifyTools(copy: string, profile: Profile, version: Version) {
  const checks = ['lint-config', 'report-attempts', 'report-label-extension']
  if (hasReportSchema(version)) checks.push('report-schema')
  if (version === API_RUNNER_CAPTURE_VERSION || version === API_UNIQUE_ATTEMPT_VERSION)
    checks.push('api-capture-runner-phase')
  const smokeChecks = hasApiData(version) ? [...checks, 'api-data-lifecycle'] : checks
  const check = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', SMOKE, profile, version, ...smokeChecks],
    {
      cwd: copy,
      env: { ...process.env, NODE_OPTIONS: '' },
      encoding: 'utf8',
      timeout: 15_000,
      windowsHide: true,
    },
  )
  if (check.error || check.status !== 0)
    throw new Error('Toolkit contract checks failed in the rehearsal copy: ' + check.stderr, {
      cause: check.error,
    })
  return checks
}

function requirements(entries: SnapshotEntry[], target: Version) {
  const checks: Check[] = ['lint', 'report']
  if (hasReportSchema(target)) checks.push('schema')
  if (
    entries.some(
      ({ kind, path }) =>
        kind === 'file' &&
        !path.endsWith('/.gitkeep') &&
        /^(?:tools\/config|tools\/custom)\//u.test(path),
    )
  )
    checks.push('extensions')
  return checks
}

interface Location {
  root: string
  copy: string
  runnerRequired: boolean
}

function reference({ root, copy }: Location, { target, fingerprint }: PlanReference, id: string) {
  return { schema: 2, project: root, copy, target, fingerprint, id }
}

/** Copy the project, verify the embedded release and expose the separate project approval paths. */
export function rehearse(location: Location, plan: Preview, fingerprint: string) {
  const { root, copy, runnerRequired } = location
  revalidate(plan, fingerprint)
  copySnapshot(root, copy, snapshot(root))
  revalidate(previewProject(copy, plan.profile, plan.target), fingerprint)
  promote(copy, plan.profile, plan.target, fingerprint)
  const checks = verifyTools(copy, plan.profile, plan.target)
  const entries = snapshot(copy)
  const identity = reference(location, { target: plan.target, fingerprint }, randomUUID())
  ensureStateDirectory(copy)
  atomicBytes(
    copy,
    RECEIPT,
    serialize({ reference: identity, inputs: digest(serialize(entries)) }),
    {
      exclusive: true,
    },
  )
  return {
    status: 'rehearsed',
    copy,
    version: plan.target,
    checks,
    suiteChecks: 'pending',
    reference: identity,
    requiredChecks: requirements(entries, plan.target),
    runnerRequired,
    ...approvalPaths(copy),
  } as const
}

function readReceipt(location: Location, plan: PlanReference) {
  const bytes = proofBytes(location.copy, RECEIPT, 64 * 1024)
  const evidence = bytes && decode(bytes)
  if (
    !isRecord(evidence) ||
    !isRecord(evidence.reference) ||
    typeof evidence.reference.id !== 'string'
  )
    throw new Error('Rehearse this toolkit plan in a fresh isolated copy first')
  const expected = reference(location, plan, evidence.reference.id)
  if (!isDeepStrictEqual(evidence.reference, expected))
    throw new Error('Rehearse this toolkit plan in a fresh isolated copy first')
  return { reference: expected, inputs: evidence.inputs }
}

/** Confirm exact rehearsal inputs, then verify project evidence for the reviewed plan and copy. */
export function verifyRehearsal(location: Location, profile: Profile, plan: PlanReference) {
  const { copy, runnerRequired } = location
  const { reference: identity, inputs } = readReceipt(location, plan)
  assertRecovered(copy, profile)
  if (previewProject(copy, profile, plan.target).status !== 'unchanged')
    throw new Error('The official toolkit in the rehearsal copy changed')
  const entries = snapshot(copy)
  if (inputs !== digest(serialize(entries)))
    throw new Error('An inventoried file changed, appeared or disappeared in the rehearsal copy')
  return verifyApproval(copy, {
    reference: identity,
    requiredChecks: requirements(entries, plan.target),
    runnerRequired,
  })
}
