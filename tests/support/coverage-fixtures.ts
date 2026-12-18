import assert from 'node:assert/strict'

import { digest } from '../../src/core/shared/hash.js'
import type {
  CoverageLedger,
  CoverageLink,
  ProofPointer,
  ProofRole,
} from '../../src/modules/automation/diagnostics/coverage.js'
import type {
  Checkpoint,
  ForensicsInput,
  Operand,
  Scalar,
  Subject,
  Terminal,
  Trace,
  TraceEvent,
} from '../../src/modules/automation/diagnostics/types.js'
import { requireForensicsInput } from '../../src/modules/automation/diagnostics/validation.js'

/** Shared synthetic lab and manifests for the coverage cycle tests. Data is fictitious. */
export type Build = 'defective' | 'corrected'
export type Spec = 'status-only' | 'persistence'
export type Seed = Readonly<Record<string, string>>

export const defaultSeed: Seed = { 'REC-1': 'active', 'REC-2': 'active' }

/** Disposable lab: a record store whose defective build answers HTTP 200 without deleting. */
export class DeletionLab {
  readonly records: Map<string, string>
  constructor(
    readonly build: Build,
    seed: Seed = defaultSeed,
    readonly status = 200,
  ) {
    this.records = new Map(Object.entries(seed))
  }
  state(id: string): Scalar {
    return this.records.get(id) ?? 'absent'
  }
  remove(id: string) {
    if (this.build === 'corrected' && this.status === 200) this.records.delete(id)
    return this.status
  }
}

const record = (id: string, stage: Subject['stage']): Subject => ({
  stage,
  target: `records/${id}`,
  field: 'state',
})

const effectSubject = record('REC-1', 'persistence')
const baselineSubject = record('REC-1', 'api')
const controlAfter = record('REC-2', 'persistence')
const controlBefore = record('REC-2', 'api')
const statusSubject: Subject = { stage: 'api', target: 'records/REC-1', field: 'httpStatus' }
const effect: Checkpoint = { subject: effectSubject, expected: 'absent' }
const control: Checkpoint = { subject: controlAfter, expected: 'active' }

/** One spec step: read a value from the lab and, when `expected` is set, assert it literally. */
export interface Step {
  name: 'control-before' | 'baseline' | 'status' | 'effect' | 'control-after'
  subject: Subject
  read: (lab: DeletionLab) => Scalar
  expected: Scalar | undefined
}

/** Steps of each spec in execution order; `initial` is the asserted baseline of REC-1. */
export function steps(spec: Spec, initial: Scalar = 'active'): Step[] {
  const strict = spec === 'persistence'
  const asserted = (value: Scalar) => (strict ? value : undefined)
  return [
    {
      name: 'control-before',
      subject: controlBefore,
      read: (lab) => lab.state('REC-2'),
      expected: asserted('active'),
    },
    {
      name: 'baseline',
      subject: baselineSubject,
      read: (lab) => lab.state('REC-1'),
      expected: asserted(initial),
    },
    { name: 'status', subject: statusSubject, read: (lab) => lab.remove('REC-1'), expected: 200 },
    {
      name: 'effect',
      subject: effectSubject,
      read: (lab) => lab.state('REC-1'),
      expected: asserted('absent'),
    },
    {
      name: 'control-after',
      subject: controlAfter,
      read: (lab) => lab.state('REC-2'),
      expected: asserted('active'),
    },
  ]
}

/** Runner that records observations and literal comparisons and stops at the first failure. */
class Recorder {
  events: TraceEvent[] = []
  failure: number | undefined
  private next = 1
  check(subject: Subject, value: Scalar, expected: Scalar | undefined) {
    if (this.failure !== undefined) return
    const observed = this.next++
    this.events.push({ kind: 'observation', sequence: observed, subject, value })
    if (expected === undefined) return
    const sequence = this.next++
    const literal: Operand = { kind: 'literal', value: expected }
    this.events.push({ kind: 'comparison', sequence, actual: observed, expected: literal })
    if (value !== expected) this.failure = sequence
  }
  terminal(): Terminal {
    const failure = this.failure
    return failure === undefined ? { kind: 'passed' } : { kind: 'failed', sequence: failure }
  }
}

export function scopeOf(spec: Spec) {
  return {
    organization: 'example',
    product: 'synthetic-records',
    environment: 'isolated-local',
    project: 'records-suite',
    profile: 'default',
    testRevision: `${spec}-v1`,
  }
}

/** Variations of one execution: initial mass, HTTP status of the action and spec steps. */
export interface Custom {
  seed?: Seed
  status?: number
  steps?: Step[]
}

/** Serialized ForensicsInput of one run, validated by the Forensics contract before use. */
export function manifest(
  spec: Spec,
  build: Build,
  run: string,
  delivery = `records-${build}`,
  custom: Custom = {},
): string {
  const lab = new DeletionLab(build, custom.seed, custom.status)
  const recorder = new Recorder()
  for (const step of custom.steps ?? steps(spec))
    recorder.check(step.subject, step.read(lab), step.expected)
  const scope = scopeOf(spec)
  const attempt = { run, caseId: 'DEL-01', repeat: 0, retry: 0 }
  const { events } = recorder
  const trace: Trace = { scope, delivery, attempt, events, terminal: recorder.terminal() }
  const input: ForensicsInput = {
    schema: 1,
    reference: { source: 'criteria/DELETE-REMOVES-ONLY-TARGET', revision: 'c1' },
    checkpoints: [effect, control],
    batch: { scope, delivery, expected: [attempt], traces: [trace] },
  }
  requireForensicsInput(input)
  return JSON.stringify(input)
}

export function decode(raw: string): ForensicsInput {
  const value: unknown = JSON.parse(raw)
  requireForensicsInput(value)
  return value
}

export function link(spec: Spec): CoverageLink {
  return {
    scope: scopeOf(spec),
    finding: { source: 'missions/M-INV-01/findings/F-1', revision: 'reviewed-1' },
    criterion: { source: 'criteria/DELETE-REMOVES-ONLY-TARGET', revision: 'c1' },
    test: {
      spec: { source: `specs/records/${spec}.spec.ts`, revision: `${spec}-v1` },
      caseId: 'DEL-01',
    },
    effect,
    control,
  }
}

export function pointer(role: ProofRole, raw: string, mission: string, session: string) {
  const result: ProofPointer = { role, mission, session, sha256: digest(raw) }
  return result
}

/** Ledger with a defective proof (session a) and a corrected proof (session b) plus their bytes. */
export function prove(spec: Spec, defectiveRun: Custom = {}, correctedRun: Custom = {}) {
  const defective = manifest(spec, 'defective', 'run-defective', undefined, defectiveRun)
  const corrected = manifest(spec, 'corrected', 'run-corrected', undefined, correctedRun)
  const ledger: CoverageLedger = {
    schema: 1,
    link: link(spec),
    plan: { source: 'missions/M-AUT-02/plan.md', revision: 'p1' },
    proofs: [
      pointer('defective', defective, 'M-AUT-02', 'session-a'),
      pointer('corrected', corrected, 'M-RET-03', 'session-b'),
    ],
    revocations: [],
  }
  const store = new Map([defective, corrected].map((raw): [string, string] => [digest(raw), raw]))
  return { ledger, store, defective, corrected }
}

/** Replace the n-th (1-based) occurrence of `search`, failing if it does not exist. */
export function replaceNth(raw: string, search: string, nth: number, replacement: string) {
  const parts = raw.split(search)
  assert.ok(parts.length > nth, `occurrence ${nth} of ${search} not found`)
  const head = parts.slice(0, nth).join(search)
  return `${head}${replacement}${parts.slice(nth).join(search)}`
}
