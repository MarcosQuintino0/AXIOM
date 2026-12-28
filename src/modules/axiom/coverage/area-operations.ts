/**
 * Operations of the API, from the contracts and from the code. The same address in two services is
 * two operations. The code joins a contract only when it is clear that both are the same service.
 */
import { safeLabel } from '../../../context/safety.js'
import { isRecord } from '../../../contracts/record.js'
import { comparablePath, segmentsOf } from './area-paths.js'
import { type Area, idOf } from './model.js'
import type { SourceFile } from './sources.js'
import { nameOf, wordsOf } from './words.js'

/** One operation as a file shows it. */
export interface SeenOperation {
  method: string
  path: string
  file: SourceFile
  repository: string
}
interface Operation extends SeenOperation {
  documented: boolean
  name: string
  tag: string
  /** Complete addresses, with what the contract says about its servers. */
  addresses: string[]
  /** Everything that the contract says about it, to tell a copy from another version. */
  signature: string
}
export interface FoundOperations {
  areas: Area[]
  documented: Set<string>
  gaps: string[]
}

const verbs: Record<string, string> = {
  GET: 'Consultar',
  POST: 'Enviar',
  PUT: 'Alterar',
  PATCH: 'Alterar',
  DELETE: 'Excluir',
}
const rootModule = 'Início'

type Json = Record<string, unknown>
const recordIn = (value: unknown, name: string): Json => {
  const inner = isRecord(value) ? value[name] : undefined
  return isRecord(inner) ? inner : {}
}

function parse(content: string): unknown {
  try {
    return JSON.parse(content.replace(/^\uFEFF/, ''))
  } catch {
    return undefined
  }
}

/** Fixed start of the address of a server. An address with variables is not known. */
function prefixOf(url: unknown) {
  if (typeof url !== 'string' || /[{}]/.test(url)) return []
  const base = 'http://contract.invalid'
  return URL.canParse(url, base) ? [new URL(url, base).pathname.replace(/\/+$/, '')] : []
}

function prefixes(document: unknown, item: Json, operation: Json) {
  if (!isRecord(document)) return []
  if (typeof document.basePath === 'string') return prefixOf(document.basePath)
  const servers = [operation.servers, item.servers, document.servers].find(Array.isArray) ?? []
  return servers.flatMap((server) => (isRecord(server) ? prefixOf(server.url) : []))
}

/** The operation with everything that its contract says. */
function described(seen: SeenOperation, document: unknown): Operation {
  const { method, path } = seen
  const item = recordIn(recordIn(document, 'paths'), path)
  const operation = recordIn(item, method.toLowerCase())
  const tag: unknown = Array.isArray(operation.tags) ? operation.tags[0] : ''
  const starts = prefixes(document, item, operation)
  const text = JSON.stringify([starts, item.parameters, operation])
  // A reference can change without a change in the operation.
  const shared = text.includes('"$ref"') && isRecord(document)
  const parts = shared ? [document.components, document.definitions, document.parameters] : []
  return {
    ...seen,
    documented: true,
    name: safeLabel(operation.summary, 80) || operationName(method, path),
    tag: safeLabel(tag, 60),
    addresses: ['', ...starts].map((start) => comparablePath(start + path)),
    signature: text + JSON.stringify(parts),
  }
}

const coded = (seen: SeenOperation): Operation => ({
  ...seen,
  documented: false,
  name: operationName(seen.method, seen.path),
  tag: '',
  addresses: [comparablePath(seen.path)],
  signature: seen.file.key,
})

function operationName(method: string, path: string) {
  const name = `${verbs[method] ?? method} ${nameOf(segmentsOf(path).at(-1) ?? 'raiz').toLowerCase()}`
  // An action after the variable, such as `/pedidos/{id}:cancelar`.
  const action = /[}>\]]:([\w-]+)$/.exec(path)?.[1]
  return action ? `${name} · ${nameOf(action).toLowerCase()}` : name
}

/** The module of an operation takes the name that the screens already use for the subject. */
function operationModule({ tag, path, file }: Operation, screens: readonly Area[]) {
  const first = segmentsOf(path).find((part) => !/^(?:api|v\d+|rest)$/i.test(part)) ?? ''
  const twins = screens.filter(
    (area) => first && segmentsOf(area.path)[0]?.toLowerCase() === first.toLowerCase(),
  )
  const only = (areas: readonly Area[]) => {
    const [name, ...others] = new Set(areas.map((area) => area.module))
    return others.length ? undefined : name
  }
  const repository = file.key.slice(0, -file.path.length)
  const twin = only(twins) ?? only(twins.filter((area) => area.file.startsWith(repository)))
  if (twin) return twin
  const same = (area: Area) => wordsOf(area.module).join(' ') === wordsOf(tag || first).join(' ')
  return screens.find(same)?.module ?? (tag || nameOf(first) || rootModule)
}

const keyOf = ({ repository, method, path }: Operation) =>
  JSON.stringify([repository, method, comparablePath(path)])

/** One entry for each different description. Equal copies of a contract are the same operation. */
const distinct = (operations: readonly Operation[]) =>
  [...Map.groupBy(operations, keyOf).values()].flatMap((group) => {
    const kept = [...Map.groupBy(group, ({ signature }) => signature).values()]
    return kept.flatMap(([operation]) => (operation ? [{ operation, split: kept.length > 1 }] : []))
  })

/** Operations of the code that no contract describes, and the links between repositories. */
function undocumented(code: readonly Operation[], contracts: readonly Operation[]) {
  const withCode = new Set(code.map(({ repository }) => repository))
  const linked = new Map<string, number>()
  const matches = code.map((item) => ({
    item,
    found: contracts.filter(
      ({ method, addresses }) =>
        method === item.method && addresses.includes(item.addresses[0] ?? ''),
    ),
  }))
  const users = new Map<Operation, Set<string>>()
  for (const { item, found } of matches)
    for (const contract of found)
      users.set(contract, (users.get(contract) ?? new Set()).add(item.repository))
  const left = matches.flatMap(({ item, found }) => {
    if (found.some(({ repository }) => repository === item.repository)) return []
    // A contract in a repository of its own can describe the code of only one service.
    const [contract, ...others] = found.filter(({ repository }) => !withCode.has(repository))
    if (!contract || others.length || users.get(contract)?.size !== 1) return [item]
    const pair = `${contract.file.key} foi usado para o código de ${item.repository}`
    linked.set(pair, (linked.get(pair) ?? 0) + 1)
    return []
  })
  const gaps = [...linked].map(
    ([pair, count]) =>
      `O contrato ${pair} em ${count} ${count === 1 ? 'operação' : 'operações'}. Confira se é o mesmo serviço.`,
  )
  return { left, gaps }
}

function conflicts(entries: ReturnType<typeof distinct>) {
  const split = entries.filter((entry) => entry.split)
  const groups = Map.groupBy(split, ({ operation }) => keyOf(operation))
  return [...groups.values()].flatMap((group) => {
    const [first] = group
    if (!first) return []
    const { method, path, documented } = first.operation
    const files = group.map(({ operation }) => operation.file.key).join(', ')
    return documented
      ? [
          `${method} ${path} tem descrições diferentes em ${files}. O mapa mostra cada uma. Diga qual contrato vale.`,
        ]
      : [
          `${method} ${path} aparece em ${files}. O mapa mostra cada uma, porque o endereço completo não está no código.`,
        ]
  })
}

/** Turn the operations into areas. The contracts must come in a stable order. */
export function operationAreas(
  seen: readonly SeenOperation[],
  screens: readonly Area[],
): FoundOperations {
  const documents = new Map<string, unknown>()
  const documentOf = (file: SourceFile) => {
    if (!documents.has(file.key)) documents.set(file.key, parse(file.content))
    return documents.get(file.key)
  }
  const contracts = distinct(
    seen
      .filter(({ file }) => file.kind === 'contract')
      .map((item) => described(item, documentOf(item.file))),
  )
  const code = seen.filter(({ file }) => file.kind !== 'contract').map(coded)
  const { left, gaps } = undocumented(
    code,
    contracts.map(({ operation }) => operation),
  )
  const entries = [...contracts, ...distinct(left)]
  const places = Map.groupBy(entries, ({ operation }) =>
    JSON.stringify([operation.method, comparablePath(operation.path)]),
  )
  const documented = new Set<string>()
  const areas = entries.map(({ operation, split }): Area => {
    const { method, path, file, repository, name } = operation
    const address = comparablePath(path)
    const id = idOf('a', 'backend', repository, method, address, ...(split ? [file.path] : []))
    if (operation.documented) documented.add(id)
    const alone = places.get(JSON.stringify([method, address]))?.length === 1
    const place = alone ? '' : ` · ${split ? file.key : repository}`
    const about = { module: operationModule(operation, screens), name, path, method }
    return { id, layer: 'backend', ...about, detail: `${method} ${path}${place}`, file: file.key }
  })
  return { areas, documented, gaps: [...gaps, ...conflicts(entries)] }
}
