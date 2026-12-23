import { requireThat as check } from '../../../core/shared/assertions.js'
import { readMapJson } from '../../product-map/files.js'
import { strictJson } from '../json.js'
import { namedOptions } from '../options.js'

const USAGE =
  'Expected automation risk plan OPERATIONS.json [--previous PLAN.json], automation risk pairwise MODEL.json or automation risk candidates FIELDS.json'

/** Route `automation risk`. The commands only read local JSON and return a result. */
export async function riskCommand(root: string, args: string[]): Promise<unknown> {
  const [operation, file, ...rest] = args
  if (operation === 'candidates') {
    const { candidatesCommand } = await import('./candidates/index.js')
    return candidatesCommand(root, args.slice(1))
  }
  check(file && (operation === 'plan' || operation === 'pairwise'), USAGE)
  const options = namedOptions(rest, operation === 'plan' ? ['--previous'] : [], USAGE)
  const read = (path: string) => readMapJson(root, path, strictJson)
  if (operation === 'pairwise') {
    const { parseModel } = await import('./model.js')
    const { pairwise } = await import('./pairwise.js')
    return pairwise(parseModel(await read(file)))
  }
  const { parseOperations } = await import('./input.js')
  const { parsePrevious } = await import('./reuse.js')
  const { planRisk } = await import('./plan.js')
  const operations = parseOperations(await read(file))
  const previous = options.get('--previous')
  return planRisk(operations, previous ? parsePrevious(await read(previous)) : undefined)
}
