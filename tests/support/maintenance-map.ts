import type { TestContext } from 'node:test'

import { capture, catalog, match, rule, workspace } from './maintenance-fixtures.js'

const delivery = {
  organization: 'lab',
  product: 'reservas',
  version: '1',
  environment: 'local',
  profile: 'api',
  components: { api: 'v1' },
}

/**
 * Maintenance workspace with a small OpenAPI inventory: the cancellation has a reviewed official
 * criterion and a proof, and the listing has no rule. `extra` changes the rules of the catalog.
 */
export function mapWorkspace(t: TestContext, description?: string) {
  const space = workspace(t)
  const { save, request } = space
  if (description)
    save(
      'suite/docs/regras.json',
      catalog([rule({ description }), rule({ code: 'RES-02', name: 'semUso', cases: [] })]),
    )
  save('qa/openapi.json', {
    openapi: '3.0.0',
    paths: {
      '/reservas': { get: { operationId: 'listarReservas' } },
      '/reservas/{reservaId}/cancelar': { post: { operationId: 'cancelarReserva' } },
    },
  })
  save('qa/fontes.json', {
    schema: 1,
    delivery,
    sources: [{ id: 'contrato', kind: 'openapi', path: 'qa/openapi.json' }],
  })
  save('qa/mapa.json', {
    schema: 1,
    delivery,
    criteria: [
      {
        id: 'RES-01',
        revision: '3',
        layer: 'backend',
        module: 'Reservas',
        area: 'Cancelar',
        operation: 'POST /reservas/{reservaId}/cancelar',
        expected: 'Cancelar devolve as vagas ao estoque',
        source: 'Contrato de reservas',
        authority: 'approved',
        reviewer: 'Revisor',
        mode: 'automated',
        risk: 'high',
      },
    ],
    bindings: [
      {
        id: 'B-1',
        criterion: 'RES-01',
        revision: '3',
        test: 'cancelar',
        kind: 'automated',
        status: 'reviewed',
        reviewer: 'Revisor',
        assertion: 'Compara o estado salvo',
        testRevision: 'suite-1',
      },
    ],
    observations: [],
  })
  const path = request({
    inventory: 'qa/fontes.json',
    catalog: 'qa/mapa.json',
    under: { delivery: 'v1', testRevision: 'suite-1' },
    operations: save('qa/operacoes.json', {
      schema: 1,
      operations: [
        {
          id: 'cancelar',
          method: 'POST',
          risk: 'high',
          traits: ['writes', 'stateful', 'concurrent', 'multi-tenant', 'roles', 'asynchronous'],
          rules: [{ code: 'RES-01', revision: '3' }],
        },
      ],
    }),
    evidence: [space.saveRun('atual', capture([{ readings: [match()] }]))],
  })
  return { ...space, path }
}
