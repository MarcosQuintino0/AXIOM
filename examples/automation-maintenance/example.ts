import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const CASES = {
  cancel: 'RES-01-CANCELA',
  refuse: 'RES-02-RECUSA',
} as const

const SPEC = 'tests/reservas/cancelar.spec.ts'
const CLIENT = 'src/clientes/reservas/cancelar.ts'
const TOKEN = '00000000-0000-4000-8000-000000000001'

const spec = `// Escopo: cancelamento de reservas
// Limite: laboratório sintético, sem produto real
// Regra: RES-01 e RES-02
import { expect, test } from '@playwright/test'

import { cancelar } from '../../src/clientes/reservas/cancelar.ts'

test.describe('Cancelamento de reservas', () => {
  test('Cancelar uma reserva paga muda o estado para cancelada [${CASES.cancel}]', async ({ request }) => {
    expect((await cancelar(request, 'r-1')).status()).toBe(200)
  })

  test('Cancelar uma reserva encerrada é recusado sem efeito [${CASES.refuse}]', async ({ request }) => {
    expect((await cancelar(request, 'r-2')).status()).toBe(409)
  })
})
`

const client = `import type { APIRequestContext } from '@playwright/test'

/** Envia o cancelamento de uma reserva. */
export function cancelar(request: APIRequestContext, id: string) {
  return request.post('/reservas/' + id + '/cancelar')
}
`

function rule(code: string, name: string, description: string, id: string) {
  return {
    code,
    domain: 'cancelamento',
    name,
    description,
    source: { title: 'Contrato de reservas', revision: '3', path: 'docs/contrato.md' },
    cases: [{ id, spec: SPEC }],
  }
}

const rules = {
  schema: 2,
  title: 'Regras da API de reservas',
  document: 'docs/REGRAS.md',
  coverage: 'docs/COBERTURA.md',
  domains: [{ key: 'cancelamento', title: 'Cancelamento' }],
  rules: [
    rule('RES-01', 'mudaEstado', 'Cancelar muda a reserva paga para cancelada', CASES.cancel),
    rule('RES-02', 'recusaEncerrada', 'Uma reserva encerrada não é cancelada', CASES.refuse),
  ],
}

function requirement(id: string, extra: object) {
  return {
    id,
    rule: id.slice(0, 6),
    revision: '3',
    operation: 'cancelar-reserva',
    kind: 'effect',
    target: 'reserva',
    field: 'status',
    entity: 'reserva',
    ...extra,
  }
}

const requirements = {
  schema: 1,
  author: 'Autoria sintética',
  operations: [
    { id: 'cancelar-reserva', endpoint: 'POST /reservas/{id}/cancelar', clients: [CLIENT] },
  ],
  requirements: [
    requirement('RES-01-RELEITURA', {
      family: 'persistence',
      condition: 'reserva paga',
      step: 'readback',
      stage: 'persistence',
      expected: 'cancelada',
      case: CASES.cancel,
      protects: 'Cancelamento que não gravava',
    }),
    requirement('RES-01-RESPOSTA', {
      family: 'contract',
      kind: 'field',
      condition: 'reserva paga',
      step: 'action',
      stage: 'request',
      field: 'httpStatus',
      expected: 200,
      case: CASES.cancel,
    }),
    requirement('RES-02-INTACTA', {
      family: 'rejection-no-effect',
      condition: 'reserva encerrada',
      step: 'readback',
      stage: 'persistence',
      expected: 'encerrada',
      case: CASES.refuse,
    }),
  ],
  transitions: [
    {
      id: 'RES-01-ESTADOS',
      rule: 'RES-01',
      revision: '3',
      case: CASES.cancel,
      target: 'reserva',
      field: 'status',
      entity: 'reserva',
      sequence: ['paga', 'cancelada'],
    },
  ],
}

const operations = {
  schema: 1,
  operations: [
    {
      id: 'cancelar-reserva',
      method: 'POST',
      risk: 'high',
      traits: ['writes', 'stateful', 'repeatable'],
      rules: [
        { code: 'RES-01', revision: '3' },
        { code: 'RES-02', revision: '3' },
      ],
      uncertainties: ['O que acontece ao repetir o cancelamento?'],
    },
  ],
}

function contract(maxLength: number) {
  const id = { name: 'id', in: 'path', required: true, schema: { type: 'string' } }
  const reason = { type: 'string', maxLength }
  const body = {
    required: true,
    content: { 'application/json': { schema: { type: 'object', properties: { motivo: reason } } } },
  }
  const ok = { 200: { description: 'ok' } }
  return {
    openapi: '3.1.0',
    info: { title: 'Reservas sintéticas', version: '1' },
    paths: {
      '/reservas': { post: { operationId: 'criarReserva', responses: ok } },
      '/reservas/{id}/cancelar': {
        post: {
          operationId: 'cancelarReserva',
          parameters: [id],
          requestBody: body,
          responses: { ...ok, 409: { description: 'recusada' } },
        },
      },
    },
  }
}

const scope = {
  organization: 'laboratorio',
  product: 'reservas',
  environment: 'local',
  project: 'reservas-api',
  profile: 'api',
  testRevision: 'suite-1',
}

function reading(
  entityId: string,
  criterion: string,
  [stage, field]: [string, string],
  expected: string | number,
  actual: string | number = expected,
) {
  const same = actual === expected
  return {
    criterion,
    subject: { stage, target: 'reserva', field },
    expected,
    actual,
    entity: { alias: 'reserva', field: 'id', actual: entityId, expected: entityId },
    outcome: same ? 'match' : 'mismatch',
    ...(!same && { token: TOKEN }),
  }
}

/** Readings of the two cases. `stored` is the state that the synthetic product kept. */
function readings(stored: string) {
  return {
    [CASES.cancel]: [
      reading('r-1', 'RES-01', ['api', 'status'], 'paga'),
      reading('r-1', 'RES-01', ['request', 'httpStatus'], 200),
      reading('r-1', 'RES-01', ['persistence', 'status'], 'cancelada', stored),
    ],
    [CASES.refuse]: [reading('r-2', 'RES-02', ['persistence', 'status'], 'encerrada')],
  }
}

/** Write the frozen plan and a report in the format of the official capture reporter. */
function captured(delivery: string, stored = 'cancelada') {
  const run = 'execucao-' + delivery
  const phases = ['preparation', 'transport', 'readback', 'cleanup'].map((phase) => ({
    phase,
    status: 'passed',
  }))
  const attempts = Object.entries(readings(stored)).map(([caseId, items], index) => {
    const failed = items.some(({ outcome }) => outcome === 'mismatch')
    const nativeId = 'caso-' + (index + 1)
    const packet = { nativeId, caseId, retry: 0, repeat: 0, readings: items, phases }
    return {
      id: nativeId,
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
    }
  })
  const status = attempts.some((item) => item.status === 'failed') ? 'failed' : 'passed'
  const expected = attempts.map(({ caseId }) => ({ run, caseId, repeat: 0, retry: 0 }))
  return {
    plan: { schema: 1, scope, delivery, expected },
    report: { schema: 1, scope, delivery, run, status, globalError: false, attempts },
  }
}

const inventory = {
  schema: 1,
  delivery: {
    organization: 'laboratorio',
    product: 'reservas',
    version: 'v2',
    environment: 'local',
    profile: 'api',
    components: { api: 'v2' },
  },
  sources: [{ id: 'contrato', kind: 'openapi', path: 'qa/contrato-atual.json' }],
}

const runs = {
  anterior: captured('v1'),
  atual: captured('v2'),
  defeito: captured('v2-defeito', 'paga'),
  controle: captured('v2-alternativa'),
}

const request = {
  schema: 1,
  project: 'suite',
  profile: 'api',
  rules: 'docs/regras.json',
  requirements: 'docs/requisitos.json',
  operations: 'qa/operacoes.json',
  inventory: 'qa/fontes.json',
  under: { delivery: 'v2', testRevision: 'suite-1' },
  evidence: Object.keys(runs).map((id) => ({
    id,
    plan: 'qa/' + id + '-plano.json',
    report: 'qa/' + id + '-relatorio.json',
  })),
  current: 'atual',
  baseline: { evidence: 'anterior', requirements: 'qa/requisitos-anterior.json' },
  contract: { before: 'qa/contrato-anterior.json', after: 'qa/contrato-atual.json' },
  changedFiles: [CLIENT],
  trials: [
    {
      requirement: 'RES-01-RELEITURA',
      correct: 'atual',
      defective: 'defeito',
      control: 'controle',
    },
  ],
  history: ['anterior', 'atual'],
}

/**
 * Create a synthetic QA folder that `qa automation maintenance` can read. The captures are written
 * by hand in the reporter's format: they show how to read the reports and prove nothing about a
 * product. Refuses a folder that already has files.
 */
export function createExample(folder: string) {
  const root = resolve(folder)
  mkdirSync(root, { recursive: true })
  if (readdirSync(root).length) throw new Error('Choose an empty folder for the example')
  const save = (path: string, content: unknown) => {
    const file = join(root, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content, null, 2))
  }
  save('suite/' + SPEC, spec)
  save('suite/' + CLIENT, client)
  save('suite/docs/contrato.md', '# Contrato de reservas (revisão 3)\n')
  save('suite/docs/regras.json', rules)
  save('suite/docs/requisitos.json', requirements)
  save('qa/requisitos-anterior.json', requirements)
  save('qa/operacoes.json', operations)
  save('qa/fontes.json', inventory)
  save('qa/contrato-anterior.json', contract(200))
  save('qa/contrato-atual.json', contract(80))
  for (const [id, { plan, report }] of Object.entries(runs)) {
    save('qa/' + id + '-plano.json', plan)
    save('qa/' + id + '-relatorio.json', report)
  }
  save('qa/manutencao.json', request)
  return root
}

if (import.meta.main) {
  const [folder] = process.argv.slice(2)
  if (!folder) throw new Error('Usage: tsx examples/automation-maintenance/example.ts EMPTY_FOLDER')
  console.log(createExample(folder))
}
