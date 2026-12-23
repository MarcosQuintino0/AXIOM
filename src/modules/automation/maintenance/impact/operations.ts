import { readMapJson } from '../../../product-map/files.js'
import { type ContractChange, diffContracts } from '../contract-diff.js'
import { exactJson } from '../exact.js'
import { graphDoubts, operationSeed, type Seed, type Signal, sorted, type Suite } from './suite.js'

const RISK_OF = { breaking: 'high', ambiguous: 'medium', compatible: 'low' } as const

/** Compare endpoints ignoring how each path parameter is written. */
export function endpointKey(endpoint: string) {
  return endpoint.replace(/\{[^/}]*\}|:[A-Za-z0-9_]+/gu, '{}')
}

const EMPTY: Seed = { cases: [], rules: [], requirements: [], files: [] }

function matching(suite: Suite, { operation, previousOperation }: ContractChange) {
  const keys = new Set(
    [operation, previousOperation].flatMap((item) => (item ? [endpointKey(item)] : [])),
  )
  return sorted(
    suite.links.filter((link) => keys.has(endpointKey(link.endpoint))).map((link) => link.id),
  )
}

function describe({ detail, field, status }: ContractChange) {
  const places = [field && 'campo ' + field, status && 'status ' + status].filter(Boolean)
  return places.length ? detail + ' (' + places.join(', ') + ')' : detail
}

function doubtsOf(change: ContractChange) {
  return [
    ...(change.risk === 'ambiguous'
      ? ['A mudança em ' + change.operation + ' é compatível ou quebra quem usa a operação?']
      : []),
    ...(change.kind === 'operation-removed'
      ? ['A operação ' + change.operation + ' saiu do contrato. Que casos ainda valem?']
      : []),
  ]
}

function signalsOf(suite: Suite, change: ContractChange): Signal[] {
  const base = {
    origin: 'contract' as const,
    subject: change.operation,
    detail: describe(change),
    risk: RISK_OF[change.risk],
    questions: [],
  }
  const ids = matching(suite, change)
  if (!ids.length)
    return [
      {
        ...base,
        ...EMPTY,
        item: { id: 'endpoint:' + change.operation, operation: change.operation },
        doubts: [
          ...doubtsOf(change),
          'Nenhuma operação declarada atende a ' + change.operation + '. Que testes a usam?',
        ],
      },
    ]
  return ids.map((id) => {
    const seed = operationSeed(suite, id)
    return {
      ...base,
      ...seed,
      item: { id: 'operation:' + id, operation: id },
      doubts: [...doubtsOf(change), ...seed.files.flatMap((file) => graphDoubts(suite, file))],
    }
  })
}

/** Turn every contract difference into changes of the operations that serve its endpoint. */
export async function contractSignals(suite: Suite): Promise<Signal[]> {
  const { root, request } = suite.context
  if (!request.contract) return []
  const before = await readMapJson(root, request.contract.before, exactJson)
  const after = await readMapJson(root, request.contract.after, exactJson)
  return diffContracts(before, after).changes.flatMap((change) => signalsOf(suite, change))
}
