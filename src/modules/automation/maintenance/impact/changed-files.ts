import { exists, sourcedRules } from './case-context.js'
import {
  casesReaching,
  graphDoubts,
  mergeSeeds,
  operationSeed,
  ruleSeed,
  type Seed,
  type Signal,
  sorted,
  type Suite,
} from './suite.js'

/** A file that no spec imports is explained by the rules that name it as their source. */
function unreachedDoubts(suite: Suite, file: string, sourced: Seed[]) {
  if (!sourced.length)
    return ['Nenhum spec alcança ' + file + ' por import estático. Que casos dependem dele?']
  const bare = sourced.filter((seed) => !seed.cases.length).flatMap((seed) => seed.rules)
  const lost = bare.length
    ? [
        'Nenhum caso das regras ' +
          bare.join(', ') +
          ' foi localizado no inventário. Que casos dependem de ' +
          file +
          '?',
      ]
    : []
  return [...graphDoubts(suite, file), ...lost]
}

function doubtsOf(suite: Suite, file: string, sourced: Seed[]) {
  if (!exists(suite, file))
    return ['O arquivo ' + file + ' não foi encontrado na suíte. O que ele mudava?']
  if (suite.context.inventory.specs.includes(file)) return []
  if (!suite.graph.reach(file).size) return unreachedDoubts(suite, file, sourced)
  return graphDoubts(suite, file)
}

function signalsOf(suite: Suite, file: string): Signal[] {
  const own = { cases: casesReaching(suite, file), rules: [], requirements: [], files: [file] }
  const sourced = sourcedRules(suite, file).map((code) => ruleSeed(suite, code))
  const base = {
    origin: 'file' as const,
    subject: file,
    detail: 'O arquivo ' + file + ' mudou',
    risk: 'medium' as const,
    doubts: doubtsOf(suite, file, sourced),
    questions: [],
  }
  const clientOf = sorted(
    suite.links.filter((link) => link.clients.includes(file)).map((link) => link.id),
  )
  if (!clientOf.length)
    return [
      { ...base, ...mergeSeeds([own, ...sourced]), item: { id: 'file:' + file, operation: null } },
    ]
  return clientOf.map((id) => {
    const { requirements, rules } = operationSeed(suite, id)
    return {
      ...base,
      ...mergeSeeds([own, { cases: [], files: [], requirements, rules }, ...sourced]),
      item: { id: 'operation:' + id, operation: id },
    }
  })
}

/** Relate every changed file to the operations it serves and the specs that import it. */
export function fileSignals(suite: Suite): Signal[] {
  return sorted(suite.context.request.changedFiles).flatMap((file) => signalsOf(suite, file))
}
