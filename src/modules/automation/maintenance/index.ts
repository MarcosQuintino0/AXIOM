import { requireThat as check } from '../../../core/shared/assertions.js'

const USAGE =
  'Expected automation maintenance proofs|impact|efficacy|map REQUEST.json (map also accepts alias=directory ...)'

/** Route `automation maintenance`. Only `map` writes, and only a new snapshot under `.qa/`. */
export async function maintenanceCommand(root: string, args: string[]): Promise<unknown> {
  const [operation, path, ...grants] = args
  check(path && ['proofs', 'impact', 'efficacy', 'map'].includes(operation ?? ''), USAGE)
  check(operation === 'map' || !grants.length, USAGE)
  // Loaded on demand because the spec inventory depends on the TypeScript compiler.
  const { loadMaintenance } = await import('./request.js')
  const context = await loadMaintenance(root, path)
  if (operation === 'map') {
    const { publishApiMap } = await import('./map/index.js')
    return publishApiMap(context, grants)
  }
  if (operation === 'impact') {
    const { planImpact } = await import('./impact/index.js')
    return planImpact(context)
  }
  if (operation === 'efficacy') {
    const { assessEfficacy } = await import('./efficacy/index.js')
    return assessEfficacy(context)
  }
  const { reportProofs } = await import('./compare/index.js')
  return reportProofs(context)
}
