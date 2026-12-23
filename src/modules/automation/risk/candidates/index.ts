import { requireThat as check } from '../../../../core/shared/assertions.js'
import { readMapJson } from '../../../product-map/files.js'
import { strictJson } from '../../json.js'
import { namedOptions } from '../../options.js'
import { fieldsFromDiscovery, mergePlans } from './discovery.js'
import { parseFieldPlan } from './input.js'
import { planCandidates } from './plan.js'
import type { CandidatesReport } from './types.js'

export { fieldsFromDiscovery } from './discovery.js'
export { parseFieldPlan } from './input.js'
export { planCandidates } from './plan.js'
export type * from './types.js'

const USAGE =
  'Expected automation risk candidates FIELDS.json [--discovery DISCOVERY.json] or candidates --discovery DISCOVERY.json'

/** Run `automation risk candidates`; it only reads local JSON and returns the report. */
export async function candidatesCommand(root: string, args: string[]): Promise<CandidatesReport> {
  const [first] = args
  const file = first?.startsWith('--') ? undefined : first
  const options = namedOptions(args.slice(file ? 1 : 0), ['--discovery'], USAGE)
  const discoveryFile = options.get('--discovery')
  check(file || discoveryFile, USAGE)
  const read = (path: string) => readMapJson(root, path, strictJson)
  const plan = file ? parseFieldPlan(await read(file)) : undefined
  if (!discoveryFile) {
    check(plan, USAGE)
    return planCandidates(plan)
  }
  const discovered = fieldsFromDiscovery(await read(discoveryFile))
  return planCandidates(plan ? mergePlans(plan, discovered) : discovered)
}
