/**
 * Synthetic input for `automation maintenance benchmark`. The times are invented, so its reports
 * show the format and never describe a real gain. Every executor is declared as `synthetic`.
 */
import type { Reading } from '../../src/modules/automation/api/capture/runner/api-capture-model.js'

export type Files = Record<string, unknown>

interface Side {
  id: string
  profile: string
  workers: number
  fullyParallel: boolean
  delivery: string
  startedAt: number
  /** Duration of the whole run. The cases take part of it. */
  durationMs: number
  outcome?: 'correct' | 'defect' | 'preparation-failed'
}

export interface Laboratory {
  id: string
  product: string
  version: string
}

const TOKEN = '00000000-0000-4000-8000-000000000001'
const TEST_REVISION = 'suite-1'
export const CASES = ['PED-01', 'PED-02', 'PED-03', 'PED-04']
const CRITERION = 'pedido.cancelar.estoque'
const SUBJECT = { stage: 'persistence', target: 'pedido', field: 'estoque' } as const

const specFile = (index: number) => 'pedidos/arquivo-' + (Math.floor(index / 2) + 1) + '.spec.ts'

/** The order ID changes in every run, as it does when the product creates the resource. */
function reading(side: Side, caseId: string): Reading {
  const id = 'pedido-' + side.id + '-' + caseId
  const shared = {
    criterion: CRITERION,
    subject: SUBJECT,
    expected: 10,
    entity: { alias: 'pedido', field: 'id', actual: id, expected: id },
  }
  return side.outcome === 'defect' && caseId === CASES[0]
    ? { ...shared, actual: 7, outcome: 'mismatch', token: TOKEN }
    : { ...shared, actual: 10, outcome: 'match' }
}

function capturedAttempt(side: Side, caseId: string, index: number) {
  const id = 'nativo-' + (index + 1)
  const unprepared = side.outcome === 'preparation-failed' && index === 0
  const item = reading(side, caseId)
  const failed = unprepared || item.outcome === 'mismatch'
  const phases = unprepared
    ? [
        { phase: 'preparation', status: 'failed' },
        { phase: 'cleanup', status: 'passed' },
      ]
    : ['preparation', 'transport', 'readback', 'cleanup'].map((phase) => ({
        phase,
        status: 'passed',
      }))
  const readings = unprepared ? [] : [item]
  return {
    id,
    project: '',
    caseId,
    retry: 0,
    repeat: 0,
    status: failed ? 'failed' : 'passed',
    expectedStatus: 'passed',
    errorCount: failed ? 1 : 0,
    assertionToken: failed && !unprepared ? TOKEN : null,
    lifecycleError: false,
    packets: [JSON.stringify({ nativeId: id, caseId, retry: 0, repeat: 0, readings, phases })],
  }
}

function captureFiles(laboratory: Laboratory, side: Side) {
  const { delivery, id: run } = side
  const scope = {
    organization: 'exemplo',
    product: laboratory.product,
    environment: 'local',
    project: laboratory.product + '-api',
    profile: 'api',
    testRevision: TEST_REVISION,
  }
  const attempts = CASES.map((caseId, index) => capturedAttempt(side, caseId, index))
  const status = attempts.every((item) => item.status === 'passed') ? 'passed' : 'failed'
  const expected = CASES.map((caseId) => ({ run, caseId, repeat: 0, retry: 0 }))
  return {
    plan: { schema: 1, scope, delivery, expected },
    report: { schema: 1, scope, delivery, run, status, globalError: false, attempts },
  }
}

function nativeSpec(side: Side, caseId: string, index: number) {
  const lane = index % side.workers
  const place = Math.floor(index / side.workers)
  const each = Math.floor(side.durationMs / Math.ceil(CASES.length / side.workers)) - 10
  const result = {
    workerIndex: lane,
    parallelIndex: lane,
    status: 'passed',
    duration: each,
    errors: [],
    retry: 0,
    startTime: new Date(side.startedAt + place * each).toISOString(),
    attachments: [],
  }
  return {
    title: 'Quando um pedido é cancelado, devolve o estoque [' + caseId + ']',
    ok: true,
    id: 'nativo-' + (index + 1),
    file: specFile(index),
    line: 10,
    column: 3,
    tests: [{ projectName: '', expectedStatus: 'passed', status: 'expected', results: [result] }],
  }
}

/** Native JSON report with nested suites, reduced to the members that the command reads. */
function playwrightReport(side: Side) {
  const files = [...new Set(CASES.map((_, index) => specFile(index)))]
  return {
    config: { workers: side.workers, fullyParallel: side.fullyParallel, version: 'sintetica' },
    suites: files.map((file) => ({
      title: file,
      file,
      specs: [],
      suites: [
        {
          title: 'Cancelamento',
          file,
          specs: CASES.flatMap((caseId, index) =>
            specFile(index) === file ? [nativeSpec(side, caseId, index)] : [],
          ),
        },
      ],
    })),
    errors: [],
    stats: {
      startTime: new Date(side.startedAt).toISOString(),
      duration: side.durationMs,
      expected: CASES.length,
      unexpected: 0,
      flaky: 0,
      skipped: 0,
    },
  }
}

function writeCapture(files: Files, laboratory: Laboratory, side: Side) {
  const { plan, report } = captureFiles(laboratory, side)
  const base = 'saida/' + laboratory.id + '/' + side.id
  files[base + '-plano.json'] = plan
  files[base + '-captura.json'] = report
  return { plan: base + '-plano.json', report: base + '-captura.json' }
}

function writeRun(files: Files, laboratory: Laboratory, side: Side, pair: number) {
  const playwright = 'saida/' + laboratory.id + '/' + side.id + '.json'
  files[playwright] = playwrightReport(side)
  return {
    id: side.id,
    profile: side.profile,
    pair,
    executor: { id: 'gerador', kind: 'synthetic' },
    playwright,
    ...writeCapture(files, laboratory, side),
    job: { setup: 3000, runner: side.durationMs + 500 },
    residue: { checked: CASES.length, remaining: 0 },
  }
}

const serial = { profile: 'serial', workers: 1, fullyParallel: false }
const parallel = { profile: 'dois', workers: 2, fullyParallel: true }

/** Alternate which side starts first, leaving a gap between every execution. */
function pairedRuns(files: Files, laboratory: Laboratory, pairs: number, startedAt: number) {
  return Array.from({ length: pairs }, (_, index) => index + 1).flatMap((pair) => {
    const start = startedAt + pair * 60000
    const [first, second] = pair % 2 ? [start, start + 30000] : [start + 30000, start]
    const label = laboratory.id + '-p' + String(pair).padStart(2, '0')
    const { version: delivery } = laboratory
    const sides: Side[] = [
      { id: label + '-a', ...serial, delivery, startedAt: first, durationMs: 8000 + pair * 10 },
      { id: label + '-b', ...parallel, delivery, startedAt: second, durationMs: 4400 + pair * 10 },
    ]
    return sides.map((side) => writeRun(files, laboratory, side, pair))
  })
}

function trial(files: Files, laboratory: Laboratory, outcome: Side['outcome'], delivery: string) {
  const id = laboratory.id + '-' + delivery
  const time = { startedAt: 0, durationMs: 4400 }
  const side: Side = { id, ...parallel, ...time, delivery, outcome: outcome ?? 'correct' }
  return { id, profile: parallel.profile, ...writeCapture(files, laboratory, side) }
}

function laboratoryRequest(files: Files, laboratory: Laboratory, pairs: number, order: number) {
  const startedAt = Date.UTC(2026, 0, 10 + order)
  return {
    ...laboratory,
    environment: 'local',
    capacity: { cores: 4, maxWorkers: 4 },
    reference: serial.profile,
    profiles: [serial, parallel].map(({ profile: id, ...rest }) => ({ id, ...rest })),
    runs: pairedRuns(files, laboratory, pairs, startedAt),
    controls: [trial(files, laboratory, 'correct', 'outra-correta')],
    defects: [
      {
        ...trial(files, laboratory, 'defect', 'estoque-nao-volta'),
        case: CASES[0],
        criterion: CRITERION,
        subject: SUBJECT,
      },
    ],
  }
}

/** Two independent products, because one laboratory does not cover a qualification. */
export const LABORATORIES: Laboratory[] = [
  { id: 'pedidos-local', product: 'pedidos', version: 'v1' },
  { id: 'reservas-local', product: 'reservas', version: 'v3' },
]

/** Build every input file in memory. `pedido.json` is the request. */
export function syntheticBenchmark(laboratories = LABORATORIES, pairs = 10) {
  const files: Files = {}
  const request = {
    schema: 1,
    purpose: 'qualification',
    laboratories: laboratories.map((item, order) => laboratoryRequest(files, item, pairs, order)),
  }
  return { request, files }
}
