import { isRecord } from '../../../contracts/record.js'
import { requireThat as check } from '../../../core/shared/assertions.js'
import { readMapJson } from '../../product-map/files.js'
import { strictJson } from '../json.js'
import { discoverApi } from './discovery.js'

async function workflowCommand(root: string, args: string[]) {
  const { assessWorkflow } = await import('./workflow/index.js')
  const now = args.at(-1) === '--now'
  const files = now ? args.slice(0, -1) : args
  check(
    files.length === 1 || (files.length === 3 && files[1] === '--previous'),
    'Expected workflow FILE.json [--previous SNAPSHOT.json] [--now]',
  )
  const data = await readMapJson(root, files[0], strictJson)
  const previous = files.length === 3 ? await readMapJson(root, files[2], strictJson) : undefined
  return assessWorkflow(data, { previous, now })
}

/** Evaluate local API planning and laboratory inputs without running the application. */
export async function apiCommand(root: string, args: string[]) {
  const [action, ...rest] = args
  if (action === 'workflow') return workflowCommand(root, rest)
  if (action === 'discover') return discoverApi(root, rest)
  if (action === 'consumption') {
    const { consumptionCommand } = await import('./consumption/index.js')
    return consumptionCommand(root, rest)
  }
  if (action === 'portability') {
    check(rest.length === 1, 'Expected automation api portability PILOT.json')
    const { assessPortability } = await import('./portability.js')
    return assessPortability(await readMapJson(root, rest[0], strictJson))
  }
  if (action === 'brief') {
    const { briefCommand } = await import('./workflow/brief.js')
    return briefCommand(root, rest)
  }
  return evaluateReport(root, action, rest)
}

async function evaluateReport(root: string, action: string | undefined, rest: string[]) {
  if (action === 'capture' && rest.length === 3 && rest[1] === '--report') {
    const { convertApiCapture } = await import('./capture/index.js')
    const declaration = await readMapJson(root, rest[0], strictJson)
    check(
      isRecord(declaration) && !Object.hasOwn(declaration, 'report'),
      'Expected a separate frozen capture plan',
    )
    const report = await readMapJson(root, rest[2], strictJson)
    return convertApiCapture({ ...declaration, report })
  }
  check(
    rest.length === 1 && (action === 'metrics' || action === 'capture'),
    'Expected automation api discover|workflow|brief|metrics|capture|consumption|portability FILE.json',
  )
  const data = await readMapJson(root, rest[0], strictJson)
  if (action === 'capture') {
    const { convertApiCapture } = await import('./capture/index.js')
    return convertApiCapture(data)
  }
  const { assessMetrics } = await import('./metrics/index.js')
  return assessMetrics(data)
}
