import { readFile } from 'node:fs/promises'

import type { Comparacao } from '../../../contracts/performance.js'
import { parseComparison } from './comparison.js'
import type { Problems } from './shape.js'

/** The parsed file, or a problem and `undefined`. */
export async function readJson(file: string, where: string, problems: Problems): Promise<unknown> {
  try {
    const value: unknown = JSON.parse(await readFile(file, 'utf8'))
    return value
  } catch (error) {
    const reason = error instanceof SyntaxError ? 'não é um JSON válido' : 'não pôde ser lido'
    problems.add(where, reason)
    return undefined
  }
}

/** A comparison file in the expected shape, whose ID matches its name. */
export async function readComparison(
  file: string,
  id: string,
  problems: Problems,
): Promise<Comparacao | null> {
  const where = `comparacoes/${id}.json`
  const value = await readJson(file, where, problems)
  if (value === undefined) return null
  const comparison = parseComparison(value, where, problems)
  if (comparison.id !== id) problems.add(where, `o id dentro do arquivo não é "${id}"`)
  return comparison
}
