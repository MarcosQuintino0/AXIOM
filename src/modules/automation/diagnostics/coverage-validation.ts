import { arrayOf, isRecord, requireThat } from '../../../core/shared/assertions.js'
import type { CoverageLedger, CoverageLink, ProofPointer } from './coverage.js'
import { subjectKey } from './identity.js'
import type { Checkpoint, Reference, Scope, Subject } from './types.js'

function record(value: unknown, count: number): value is Record<string, unknown> {
  return isRecord(value) && Object.keys(value).length === count
}

function text(value: unknown): value is string {
  return (
    typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= 500
  )
}

function sha256(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
}

function reference(value: unknown): value is Reference {
  return record(value, 2) && text(value.source) && text(value.revision)
}

const scopeFields = ['organization', 'product', 'environment', 'project', 'profile', 'testRevision']

function scope(value: unknown): value is Scope {
  return record(value, 6) && scopeFields.every((field) => text(value[field]))
}

const stages: readonly unknown[] = ['request', 'api', 'persistence', 'ui']

function subject(value: unknown): value is Subject {
  return record(value, 3) && text(value.target) && text(value.field) && stages.includes(value.stage)
}

function checkpoint(value: unknown): value is Checkpoint {
  if (!record(value, 2) || !subject(value.subject)) return false
  const expected = value.expected
  return (
    expected === null ||
    typeof expected === 'boolean' ||
    (typeof expected === 'string' && expected.length <= 2000) ||
    (typeof expected === 'number' && Number.isFinite(expected))
  )
}

function testRef(value: unknown): value is CoverageLink['test'] {
  return record(value, 2) && reference(value.spec) && text(value.caseId)
}

function link(value: unknown): value is CoverageLink {
  if (!record(value, 6)) return false
  const { effect, control } = value
  return (
    scope(value.scope) &&
    reference(value.finding) &&
    reference(value.criterion) &&
    testRef(value.test) &&
    checkpoint(effect) &&
    checkpoint(control) &&
    subjectKey(effect.subject) !== subjectKey(control.subject)
  )
}

function pointer(value: unknown): value is ProofPointer {
  return (
    record(value, 4) &&
    (value.role === 'defective' || value.role === 'corrected') &&
    text(value.mission) &&
    text(value.session) &&
    sha256(value.sha256)
  )
}

function revocation(value: unknown): value is CoverageLedger['revocations'][number] {
  return record(value, 2) && sha256(value.sha256) && text(value.reason)
}

/** Validate a decoded coverage ledger before any proof is read. */
export function requireCoverageLedger(value: unknown): asserts value is CoverageLedger {
  const planned = isRecord(value) && Object.hasOwn(value, 'plan')
  requireThat(
    record(value, planned ? 5 : 4) &&
      value.schema === 1 &&
      link(value.link) &&
      (!planned || reference(value.plan)) &&
      arrayOf(value.proofs, pointer) &&
      arrayOf(value.revocations, revocation),
    'Invalid coverage ledger',
  )
}
