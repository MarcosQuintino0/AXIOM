import { eventBinding, eventsSchema } from './events.js'
import {
  type PathInjection,
  type PathReceipt,
  type PathSeed,
  type PathVerdict,
  runPath,
  verifyPath,
} from './paths.js'
import type { MissionRecord, StageRecord } from './types.js'

type Kind = 'positive' | 'control'
/** Input, output, cache read and cache write, in that order. */
type Counters = readonly [number, number, number, number]
type Envelope = Record<string, unknown>

/** Counters of one turn as the client reports them; every one of them was measured. */
interface Measured {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

/** One attempt of the study: the arm, the mission kind and what the client reports. */
interface Row {
  arm: string
  kind: Kind
  planning: Counters
  execution: Counters
  /** Identical redeliveries of the execution event that the simulated client repeats. */
  redeliveries: number
}

interface Evidence {
  receipt: PathReceipt
  verdict: PathVerdict
  proof: string
}

interface Attempt {
  row: Row
  evidence: Evidence
  record: MissionRecord
  envelope: Envelope
}

interface Manifest {
  environment: string
  expected: Envelope[]
  envelopes: Envelope[]
}

const environment = 'lab-study'
const action = 3
const eventsPerAttempt = 3
const turnsPerAttempt = 2
const childNoise: Counters = [999, 999, 999, 999]

const seed: PathSeed = {
  system: 'synthetic-lab',
  object: 'record-1',
  before: 100,
  neighbor: 50,
  change: 7,
  actions: ['flow-1', 'flow-2', 'flow-3', 'flow-4', 'flow-5', 'flow-6'],
}
const injections: Record<Kind, PathInjection | null> = {
  positive: { position: action, fault: 'lost' },
  control: null,
}
const expectedVerdict: Record<Kind, PathVerdict> = { positive: 'effect', control: 'healthy' }

const rows: readonly Row[] = [
  {
    arm: 'B',
    kind: 'positive',
    planning: [100, 20, 0, 10],
    execution: [50, 10, 5, 0],
    redeliveries: 0,
  },
  {
    arm: 'B',
    kind: 'control',
    planning: [80, 15, 0, 8],
    execution: [40, 8, 4, 0],
    redeliveries: 0,
  },
  {
    arm: 'R',
    kind: 'positive',
    planning: [60, 12, 0, 6],
    execution: [30, 6, 3, 0],
    redeliveries: 0,
  },
  {
    arm: 'R',
    kind: 'control',
    planning: [50, 10, 0, 5],
    execution: [25, 5, 2, 0],
    redeliveries: 1,
  },
]

function counts(counters: Counters): Measured {
  const [input, output, cacheRead, cacheWrite] = counters
  return { input, output, cacheRead, cacheWrite }
}

/** The client runs the real lab and asks the independent oracle what the receipt proves. */
function observe(kind: Kind): Evidence {
  const receipt = runPath(seed, action, injections[kind])
  const verdict = verifyPath(seed, receipt)
  return { receipt, verdict, proof: `${verdict}:${receipt.path}` }
}

function stageOf(
  name: 'planning' | 'execution',
  counters: Counters,
  proof: string | null,
): StageRecord {
  return {
    stage: name,
    objective: 'apply the additive change and read it back',
    permission: 'synthetic-lab',
    action: 'run the flow',
    proof,
    result: 'pass',
    durationMs: 100,
    usage: counts(counters),
    failures: [],
  }
}

function recordOf(row: Row, evidence: Evidence, family: string): MissionRecord {
  const proven = evidence.verdict === expectedVerdict[row.kind]
  return {
    schema: 'qa-mission/1',
    date: '2026-12-19',
    protocol: 'study-protocol',
    sha: 'c'.repeat(40),
    package: 'study-package',
    client: 'simulated-client',
    model: 'simulated-model',
    effort: { requested: 'medium', observed: 'medium' },
    configuration: 'study-config',
    product: 'path-lab-product',
    delivery: 'local-lab',
    family,
    mission: `${family}-${row.kind}`,
    arm: row.arm,
    pair: null,
    attempt: 1,
    agent: `${family}-op-${row.arm}-${row.kind}`,
    role: 'operator',
    stages: [
      stageOf('planning', row.planning, null),
      stageOf('execution', row.execution, evidence.proof),
    ],
    verdict: proven ? 'correct' : 'incorrect',
    proven,
    humanMs: 0,
    interventions: 0,
    clientCost: { amount: 'not-measured', currency: null },
  }
}

function event(seq: number, extra: Envelope): Envelope {
  return {
    id: `ev-${seq}`,
    seq,
    turn: 1,
    call: null,
    parent: null,
    stage: 'planning',
    clock: 'observed',
    origin: 'query',
    at: `2026-12-19T10:00:0${seq}Z`,
    durationMs: 10,
    tool: null,
    source: 'model',
    revision: null,
    bytes: null,
    repeat: 0,
    reason: null,
    status: 'ok',
    exit: null,
    proof: null,
    availability: 'withheld',
    reset: false,
    usage: null,
    ...extra,
  }
}

/** Two root turns plus one child tool call whose usage must never be added. */
function clientEvents(row: Row, proof: string): Envelope[] {
  const child = { parent: 'ev-0', source: 'tool', tool: 'lab-reader', call: 'call-1', exit: 0 }
  const execution = event(2, {
    turn: 2,
    stage: 'execution',
    usage: counts(row.execution),
    proof,
    availability: 'available',
  })
  const redelivered = Array.from({ length: row.redeliveries }, () => execution)
  return [
    event(0, { usage: counts(row.planning) }),
    event(1, { ...child, usage: counts(childNoise) }),
    execution,
    ...redelivered,
  ]
}

function simulateClient(row: Row, family: string): Attempt {
  const evidence = observe(row.kind)
  const record = recordOf(row, evidence, family)
  const envelope: Envelope = {
    schema: eventsSchema,
    mission: record.mission,
    attempt: record.attempt,
    agent: record.agent,
    environment,
    binding: eventBinding(record, environment),
    usageMode: 'incremental',
    events: clientEvents(row, evidence.proof),
  }
  return { row, evidence, record, envelope }
}

function manifestOf(attempts: readonly Attempt[]): Manifest {
  return {
    environment,
    expected: attempts.map(({ record }) => ({
      agent: record.agent,
      binding: eventBinding(record, environment),
      events: eventsPerAttempt,
      turns: turnsPerAttempt,
    })),
    envelopes: attempts.map(({ envelope }) => envelope),
  }
}

/** Generate four synthetic operator attempts, their lab proofs and a detached manifest.
 * Use one fresh ledger per family. No model is called and no files are written.
 */
export function studySample(family: string) {
  if (!/^[a-z][a-z0-9-]{0,39}$/.test(family)) throw new Error('Invalid synthetic family')
  const attempts = rows.map((row) => simulateClient(row, family))
  return {
    records: attempts.map((a) => a.record),
    proofs: attempts.map((a) => a.evidence),
    manifest: manifestOf(attempts),
  }
}
