import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { TestContext } from 'node:test'

import type {
  NativeAttempt,
  PhaseReading,
  Reading,
} from '../../src/modules/automation/api/capture/runner/api-capture-model.js'

/** Token shape that the capture gives to one confirmed mismatch. */
const TOKEN = '00000000-0000-4000-8000-000000000001'
export const CASE = 'RES-01-ESTOQUE'
export const SPEC = 'tests/reservas/cancelar.spec.ts'
export const CLIENT = 'src/clientes/reservas/cancelar.ts'
export const OPERATION = 'POST /reservas/{id}/cancelar'

const scope = {
  organization: 'lab',
  product: 'reservas',
  environment: 'local',
  project: 'reservas-api',
  profile: 'api' as const,
  testRevision: 'suite-1',
}

export const allPhases: PhaseReading[] = [
  { phase: 'preparation', status: 'passed' },
  { phase: 'transport', status: 'passed' },
  { phase: 'readback', status: 'passed' },
  { phase: 'cleanup', status: 'passed' },
]

/** A confirmed comparison of the status of one synthetic reservation. */
export function match(extra: Partial<Extract<Reading, { outcome: 'match' }>> = {}): Reading {
  const expected = extra.expected ?? 'cancelada'
  return {
    criterion: 'RES-01',
    subject: { stage: 'persistence', target: 'reserva', field: 'status' },
    expected,
    actual: expected,
    entity: { alias: 'reserva', field: 'id', actual: 'r-1', expected: 'r-1' },
    outcome: 'match',
    ...extra,
  }
}

/** The same comparison when the product kept another state. */
export function mismatch(actual = 'ativa'): Reading {
  return {
    criterion: 'RES-01',
    subject: { stage: 'persistence', target: 'reserva', field: 'status' },
    expected: 'cancelada',
    actual,
    entity: { alias: 'reserva', field: 'id', actual: 'r-1', expected: 'r-1' },
    outcome: 'mismatch',
    token: TOKEN,
  }
}

export interface CaseRun {
  caseId?: string
  readings: Reading[]
  phases?: PhaseReading[]
  native?: Partial<NativeAttempt>
}

/** Build a frozen plan and its native report exactly as the official reporter writes them. */
export function capture(
  cases: CaseRun[],
  identity: { delivery?: string; run?: string; testRevision?: string } = {},
) {
  const { delivery = 'v1', run = 'run-1', testRevision = 'suite-1' } = identity
  const context = { ...scope, testRevision }
  const attempts = cases.map((item, index): NativeAttempt => {
    const { caseId = CASE, readings, phases = allPhases } = item
    const failed = readings.some(({ outcome }) => outcome !== 'match')
    const id = 'native-' + (index + 1)
    const packet = { nativeId: id, caseId, retry: 0, repeat: 0, readings, phases }
    return {
      id,
      project: '',
      caseId,
      retry: 0,
      repeat: 0,
      status: failed ? 'failed' : 'passed',
      expectedStatus: 'passed',
      errorCount: failed ? 1 : 0,
      assertionToken: failed ? TOKEN : null,
      lifecycleError: false,
      packets: [JSON.stringify(packet)],
      ...item.native,
    }
  })
  const status = attempts.every((item) => item.status === 'passed') ? 'passed' : 'failed'
  return {
    plan: {
      schema: 1,
      scope: context,
      delivery,
      expected: cases.map(({ caseId = CASE }) => ({ run, caseId, repeat: 0, retry: 0 })),
    },
    report: { schema: 1, scope: context, delivery, run, status, globalError: false, attempts },
  }
}

export function requirement(extra: object = {}) {
  return {
    id: 'RES-01-A',
    rule: 'RES-01',
    revision: '3',
    operation: 'cancelar',
    family: 'persistence',
    kind: 'effect',
    condition: 'reserva paga',
    step: 'readback',
    stage: 'persistence',
    target: 'reserva',
    field: 'status',
    entity: 'reserva',
    expected: 'cancelada',
    case: CASE,
    ...extra,
  }
}

export function requirements(items: object[] = [requirement()], extra: object = {}) {
  return {
    schema: 1,
    author: 'Ana',
    operations: [{ id: 'cancelar', endpoint: OPERATION, clients: [CLIENT] }],
    requirements: items,
    ...extra,
  }
}

export function rule(extra: object = {}) {
  return {
    code: 'RES-01',
    domain: 'cancelamento',
    name: 'devolveVagas',
    description: 'Cancelar uma reserva devolve as vagas ao estoque',
    source: { title: 'Contrato de reservas', revision: '3' },
    cases: [{ id: CASE, spec: SPEC }],
    ...extra,
  }
}

export function catalog(rules: object[] = [rule()]) {
  return {
    schema: 2,
    title: 'Regras de reservas',
    document: 'docs/REGRAS.md',
    coverage: 'docs/COBERTURA.md',
    domains: [{ key: 'cancelamento', title: 'Cancelamento' }],
    rules,
  }
}

const spec = `// Escopo: cancelamento de reservas
// Limite: laboratório local
// Regra: RES-01
import { expect, test } from '@playwright/test'

import { cancelar } from '../../src/clientes/reservas/cancelar.ts'

test.describe('Cancelamento', () => {
  test('Cancelar devolve as vagas [${CASE}]', async ({ request }) => {
    expect((await cancelar(request)).status()).toBe(200)
  })
})
`

/**
 * Create a disposable QA root with a synthetic suite in `suite/`. Without other values, one rule
 * has one case, one requirement and one run named `atual` that proves it.
 */
export function workspace(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-maintenance-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const save = (path: string, content: unknown) => {
    const file = join(root, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content))
    return path
  }
  const saveRun = (id: string, run: ReturnType<typeof capture>) => ({
    id,
    plan: save('qa/' + id + '-plano.json', run.plan),
    report: save('qa/' + id + '-relatorio.json', run.report),
  })
  save('suite/' + SPEC, spec)
  save(
    'suite/' + CLIENT,
    "import type { APIRequestContext } from '@playwright/test'\n\nexport function cancelar(request: APIRequestContext) {\n  return request.post('/reservas/r-1/cancelar')\n}\n",
  )
  save('suite/docs/regras.json', catalog())
  save('suite/docs/requisitos.json', requirements())
  const request = (extra: object = {}) =>
    save('qa/manutencao.json', {
      schema: 1,
      project: 'suite',
      profile: 'api',
      rules: 'docs/regras.json',
      requirements: 'docs/requisitos.json',
      evidence: [saveRun('atual', capture([{ readings: [match()] }]))],
      current: 'atual',
      ...extra,
    })
  return { root, save, saveRun, request }
}
