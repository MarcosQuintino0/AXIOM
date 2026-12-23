import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { fingerprint } from '../../src/context/knowledge/merge.js'
import { preview } from '../../src/context/knowledge/onboarding.js'
import { createExample } from '../automation-maintenance/example.js'

const CONTRACT = `Cancelar uma reserva paga muda o estado para cancelada.
Uma reserva encerrada não é cancelada.
`

export const scope = {
  organization: 'laboratorio',
  product: 'reservas',
  version: '2',
  asOf: '2026-12-14',
  sources: ['contrato', 'pareceres'],
  blind: false,
}

export const catalog = {
  products: [
    {
      organization: scope.organization,
      product: scope.product,
      name: 'Reservas sintéticas',
      version: scope.version,
      sources: [
        {
          id: 'contrato',
          component: 'contrato',
          revision: '3',
          kind: 'rule',
          path: 'inputs/reservas/contrato.md',
        },
        { id: 'pareceres', kind: 'stored' },
      ],
    },
  ],
}

/** Maintenance request over one delivery. Only the correct one has a defect to be compared with. */
function maintenance(current: string, delivery: string) {
  return {
    schema: 1,
    project: 'suite',
    profile: 'api',
    rules: 'docs/regras.json',
    requirements: 'docs/requisitos.json',
    under: { delivery, testRevision: 'suite-1' },
    evidence: ['atual', 'defeito', 'controle'].map((id) => ({
      id,
      plan: 'qa/' + id + '-plano.json',
      report: 'qa/' + id + '-relatorio.json',
    })),
    current,
    trials:
      current === 'atual'
        ? [
            {
              requirement: 'RES-01-RELEITURA',
              correct: 'atual',
              defective: 'defeito',
              control: 'controle',
            },
          ]
        : [],
  }
}

/**
 * Create a synthetic QA folder with a suite, a local collection still to be applied and two
 * exchange requests: one delivery with a divergence and the corrected one. The two rules of the
 * contract are already linked to the suite. Refuses a folder that already has files.
 */
export function createExchangeExample(folder: string) {
  const root = createExample(folder)
  const save = (path: string, content: unknown) => {
    const file = join(root, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content, null, 2))
  }
  save('scope.json', scope)
  save('catalog.json', catalog)
  save('inputs/reservas/contrato.md', CONTRACT)
  const links = preview(root, scope, 'catalog.json').items.map((item, index) => ({
    rule: 'RES-0' + (index + 1),
    revision: '3',
    record: item.id,
    digest: fingerprint(item),
  }))
  const exchange = (request: string, delivery: string) => ({
    schema: 1,
    maintenance: request,
    scope: 'scope.json',
    catalog: 'catalog.json',
    delivery,
    source: 'automacao-reservas',
    responsible: 'qa-reservas',
    reviewer: 'revisor-independente',
    links,
  })
  save('qa/manutencao-divergencia.json', maintenance('defeito', 'v2-defeito'))
  save('qa/manutencao-corrigida.json', maintenance('atual', 'v2'))
  save('qa/intercambio.json', exchange('qa/manutencao-divergencia.json', 'v2-defeito'))
  save('qa/intercambio-corrigido.json', exchange('qa/manutencao-corrigida.json', 'v2'))
  return root
}

if (import.meta.main) {
  const [folder] = process.argv.slice(2)
  if (!folder) throw new Error('Usage: tsx examples/automation-exchange/example.ts EMPTY_FOLDER')
  console.log(createExchangeExample(folder))
}
