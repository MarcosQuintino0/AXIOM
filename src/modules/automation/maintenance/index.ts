import { requireThat as check } from '../../../core/shared/assertions.js'
import type { MaintenanceContext } from './model.js'

const USAGE =
  'Expected automation maintenance proofs|comparisons|impact|efficacy|redundancies REQUEST.json, ' +
  'risks|map REQUEST.json [alias=directory ...], tasks REQUEST.json [ITEM_ID], ' +
  'or benchmark|exchange FILE.json'

type Run = (context: MaintenanceContext, extra: string[]) => unknown

interface Operation {
  /** How many arguments may follow the request. */
  extra: number
  run: Run
}

// Modules are loaded on demand: a command never pays for, or fails because of, another one.
const OPERATIONS: Record<string, Operation> = {
  proofs: {
    extra: 0,
    run: async (context) => (await import('./compare/index.js')).reportProofs(context),
  },
  comparisons: {
    extra: 0,
    run: async (context) => (await import('./comparisons/index.js')).reportComparisons(context),
  },
  impact: {
    extra: 0,
    run: async (context) => (await import('./impact/index.js')).planImpact(context),
  },
  efficacy: {
    extra: 0,
    run: async (context) => (await import('./efficacy/index.js')).assessEfficacy(context),
  },
  redundancies: {
    extra: 0,
    run: async (context) => (await import('./tasks/redundancies.js')).reportRedundancies(context),
  },
  tasks: {
    extra: 1,
    run: async (context, [item]) => (await import('./tasks/index.js')).reportTasks(context, item),
  },
  risks: {
    extra: Infinity,
    run: async (context, grants) => (await import('./risks/index.js')).reportRisks(context, grants),
  },
  map: {
    extra: Infinity,
    run: async (context, grants) => (await import('./map/index.js')).publishApiMap(context, grants),
  },
}

/** Commands with their own input format, which do not read a maintenance request. */
async function standalone(root: string, operation: string | undefined, path: string) {
  if (operation === 'benchmark') {
    const { benchmarkCommand } = await import('./benchmark/index.js')
    return benchmarkCommand(root, path)
  }
  const { exchangeCommand } = await import('./exchange/index.js')
  return exchangeCommand(root, path)
}

/** Route `automation maintenance`. The commands of this module only write new files in `.qa/`. */
export async function maintenanceCommand(root: string, args: string[]): Promise<unknown> {
  const [operation = '', path, ...extra] = args
  check(path, USAGE)
  if (operation === 'benchmark' || operation === 'exchange') {
    check(!extra.length, USAGE)
    return standalone(root, operation, path)
  }
  const selected = Object.hasOwn(OPERATIONS, operation) ? OPERATIONS[operation] : undefined
  check(selected && extra.length <= selected.extra, USAGE)
  // Loaded on demand because the spec inventory depends on the TypeScript compiler.
  const { loadMaintenance } = await import('./request.js')
  return selected.run(await loadMaintenance(root, path), extra)
}
