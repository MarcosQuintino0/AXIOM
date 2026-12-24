import { requireThat as check } from '../../core/shared/assertions.js'
import { readMapJson, sourceRoots } from '../product-map/files.js'
import { planAutomation } from './decision/index.js'
import { strictJson } from './json.js'
import type { Origin } from './oracle/execution.js'
import { assessPlannedScope } from './planned-scope.js'
import { assessDelivery, documentAutomation, parseScope } from './review.js'

/** Route QA-only automation commands independently of investigation sessions. */
export async function automationCommand(root: string, args: string[]): Promise<unknown> {
  const [action = '', ...parameters] = args
  if (action === 'api') return apiDispatch(root, parameters)
  if (action === 'web') {
    const { webCommand } = await import('./web/index.js')
    return webCommand(root, parameters)
  }
  if (action === 'decide') return decideCommand(root, parameters)
  if (action === 'access') {
    const { accessCommand } = await import('./access/index.js')
    return accessCommand(root, parameters)
  }
  return projectDispatch(root, action, parameters)
}

async function projectDispatch(root: string, action: string, parameters: string[]) {
  if (action === 'identity') {
    const { deliveryIdentity } = await import('./link.js')
    check(parameters.length === 1, 'Expected automation identity DELIVERY.json')
    return deliveryIdentity(await readMapJson(root, parameters[0]))
  }
  if (action === 'link') {
    const { linkCommand } = await import('./link.js')
    return linkCommand(root, parameters)
  }
  if (action === 'audit') {
    const { auditCommand } = await import('./audit/index.js')
    return auditCommand(root, parameters)
  }
  if (action === 'contrast') {
    const { contrastCommand } = await import('./collect.js')
    return contrastCommand(root, parameters)
  }
  if (action === 'adopt') {
    const { adoptCommand } = await import('./adopt.js')
    return adoptCommand(root, parameters)
  }
  if (action === 'tools') {
    const { toolkitCommand } = await import('./toolkit/index.js')
    return toolkitCommand(root, parameters)
  }
  if (action === 'project') {
    const { projectCommand } = await import('./project/index.js')
    return projectCommand(root, parameters)
  }
  if (['doctor', 'forensics'].includes(action)) {
    const { diagnosticsCommand } = await import('./diagnostics/index.js')
    return diagnosticsCommand(root, [action, ...parameters])
  }
  return authoringDispatch(root, action, parameters)
}

/** Commands that plan, organize and check what a suite author writes. */
async function authoringDispatch(root: string, action: string, parameters: string[]) {
  if (action === 'standards') {
    const { standardsCommand } = await import('./standards/index.js')
    return standardsCommand(root, parameters)
  }
  if (action === 'rules') {
    const { rulesCommand } = await import('./rules/index.js')
    return rulesCommand(root, parameters)
  }
  if (action === 'oracle') {
    const { oracleCommand } = await import('./oracle/index.js')
    return oracleCommand(root, parameters)
  }
  if (action === 'risk') {
    const { riskCommand } = await import('./risk/index.js')
    return riskCommand(root, parameters)
  }
  if (action === 'maintenance') {
    const { maintenanceCommand } = await import('./maintenance/index.js')
    return maintenanceCommand(root, parameters)
  }
  if (action === 'promotion') {
    const { promotionCommand } = await import('./promotion/index.js')
    return promotionCommand(root, parameters)
  }
  return reviewCommand(root, action, parameters)
}

async function apiDispatch(root: string, parameters: string[]) {
  if (parameters[0] === 'gate') return reviewCommand(root, 'gate', parameters.slice(1), true)
  const { apiCommand } = await import('./api/index.js')
  return apiCommand(root, parameters)
}

function verificationMode(plan: ReturnType<typeof parseScope> | undefined) {
  if (plan?.controlToken) return 'pinned-control'
  return plan?.review ? 'unverified-control' : 'normalized'
}

function inventoryComplete(inventory: Record<string, number>) {
  return Object.values(inventory).every((count) => count === 0)
}

async function readScope(root: string, path: string | undefined) {
  check(path, 'Expected a scope JSON for gate')
  const manifest = await readMapJson(root, path, strictJson)
  return { manifest, plan: parseScope(manifest) }
}

async function comparePlan(
  root: string,
  plan: ReturnType<typeof parseScope> | undefined,
  parameters: string[],
) {
  if (!plan) return undefined
  check(!parameters.some((arg) => arg.startsWith('--plan=')), 'Use --plan followed by a JSON path')
  if (parameters[0] !== '--plan') return undefined
  const [, path] = parameters.splice(0, 2)
  check(path, 'Expected a pre-generation plan JSON after --plan')
  return assessPlannedScope(await readMapJson(root, path, strictJson), plan)
}

function requireCleanupRoute(apiGate: boolean, plan: ReturnType<typeof parseScope> | undefined) {
  check(
    apiGate || !plan?.required.some((item) => item.dataMode === 'write'),
    'A planned write requires automation api gate with cleanup receipts',
  )
}

function validateReview(
  action: string | undefined,
  file: string | undefined,
): asserts file is string {
  check(
    action === 'document' || action === 'gate',
    'Expected automation access|api|web|decide|project|rules|standards|audit|adopt|contrast|identity|link|doctor|forensics|document|gate|maintenance|oracle|promotion|risk|tools',
  )
  check(file, 'Expected one JSON file, plus a scope JSON for gate')
}

async function reviewCommand(
  root: string,
  action: string | undefined,
  parameters: string[],
  apiGate = false,
) {
  const [file, ...remaining] = parameters
  validateReview(action, file)
  const { manifest, plan } =
    action === 'gate'
      ? await readScope(root, remaining.shift())
      : { manifest: undefined, plan: undefined }
  const coveragePlan = await comparePlan(root, plan, remaining)
  requireCleanupRoute(apiGate, plan)
  const reconcile = apiGate
    ? await cleanupProof(root, plan, remaining, coveragePlan !== undefined)
    : undefined
  const oracle = oracleProof(root, plan, remaining)
  const { input, changes, scope, withheld, duplicateCount, origins } = await reviewInput(
    root,
    file,
    remaining,
    plan,
  )
  const cleanup = await reconcile?.(origins)
  const inventory = { ...scope, withheld, changed: changes.length }
  if (action === 'document') return { ...documentAutomation(input), inventory }
  check(!duplicateCount, 'Repeated run identity')
  const decision = assessDelivery(input, manifest)
  const result = gateResult(decision, plan, inventory, { coveragePlan, cleanup })
  if (!oracle) return result
  const verdict = await oracle(origins)
  return { ...result, oracle: verdict, passed: result.passed && verdict.passed }
}

function gateResult(
  decision: ReturnType<typeof assessDelivery>,
  plan: ReturnType<typeof parseScope> | undefined,
  inventory: Record<string, number>,
  extras: { coveragePlan: { matched: boolean } | undefined; cleanup: object | undefined },
) {
  const { coveragePlan, cleanup } = extras
  const verification = verificationMode(plan)
  return {
    ...decision,
    verification,
    inventory,
    ...(coveragePlan && { coveragePlan }),
    ...(cleanup && { cleanup }),
    passed:
      decision.passed &&
      verification !== 'unverified-control' &&
      inventoryComplete(inventory) &&
      coveragePlan?.matched !== false,
  }
}

/** Take the optional `--oracle REQUEST.json --seal SEAL` that follows --plan and --cleanup. */
function oracleProof(
  root: string,
  plan: ReturnType<typeof parseScope> | undefined,
  args: string[],
) {
  if (!plan) return undefined
  check(!args.some((arg) => arg.startsWith('--oracle=')), 'Use --oracle followed by a JSON path')
  if (args[0] !== '--oracle') return undefined
  const [, path, option, seal] = args.splice(0, 4)
  check(path && option === '--seal' && seal, 'Expected --oracle REQUEST.json --seal SEAL')
  return async (origins: Origin[]) => {
    const { gateOracle, readExecutions } = await import('./oracle/index.js')
    const executions = plan.review ? await readExecutions(root, plan.review, origins) : []
    return gateOracle(root, path, seal, { required: plan.required, executions })
  }
}

async function reviewInput(
  root: string,
  file: string,
  grants: string[],
  plan: ReturnType<typeof parseScope> | undefined,
) {
  if (!plan?.review) {
    const { resolveProductCatalog } = await import('../product-map/index.js')
    return {
      ...(await resolveProductCatalog(root, await readMapJson(root, file), sourceRoots(grants))),
      origins: [],
    }
  }
  const { reviewedCatalog } = await import('./link.js')
  const { resolved, imported, origins } = await reviewedCatalog(
    root,
    [file, plan.review, ...grants],
    plan.controlToken,
  )
  const attempts = new Set(
    imported.map((item) => JSON.stringify([item.binding, item.testRevision, item.run])),
  )
  for (const item of plan.required) {
    check(
      item.runs.every((run) =>
        attempts.has(JSON.stringify([item.binding, item.testRevision, run])),
      ),
      'A mandatory attempt lacks a fresh comparison for binding ' + item.binding,
    )
  }
  return { ...resolved, origins }
}

async function cleanupProof(
  root: string,
  plan: ReturnType<typeof parseScope> | undefined,
  args: string[],
  hasPlan: boolean,
) {
  check(
    hasPlan && plan?.controlToken && plan.review,
    'API gate requires --plan and pinned control review',
  )
  const [option, path] = args.splice(0, 2)
  check(option === '--cleanup' && path, 'Expected --cleanup RECEIPTS.json after --plan')
  const { reconcileCleanup } = await import('./api/receipts.js')
  const data = await readMapJson(root, path, strictJson)
  return (origins: Parameters<typeof reconcileCleanup>[3]) =>
    reconcileCleanup(root, plan, data, origins)
}

async function decideCommand(root: string, parameters: string[]) {
  check(parameters.length === 1, 'Expected one JSON file')
  return planAutomation(await readMapJson(root, parameters[0], strictJson))
}
