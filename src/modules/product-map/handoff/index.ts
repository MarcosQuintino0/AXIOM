import {
  type PlanEvent,
  type PlanTarget,
  previewPlan,
  readPlans,
  recordPlan,
} from '../../../context/knowledge/plans.js'
import { requireThat as check } from '../../../core/shared/assertions.js'
import { digest } from '../../../core/shared/hash.js'
import { readMapJson, relativeSource, sourceRoots } from '../files.js'
import { loadCriterion, resolveCriterion } from '../query.js'
import {
  inspectSession,
  parseReadGrant,
  parseRecordGrant,
  type RecordGrant,
  type SessionRef,
} from './grant.js'

interface Files {
  map: string
  request: string
  roots: Map<string, string>
}

interface ListedPlan {
  risk: string
  key: string
  receipt: string
  recordedAt: string
}

/** Validate request, sessions and scope before the exact query or any knowledge read. */
async function preflight(root: string, files: Files, producer: SessionRef, consumer?: SessionRef) {
  const snapshot = await loadCriterion(root, files.map, files.request, files.roots)
  const { request } = snapshot
  const source = await inspectSession(root, producer, request.delivery)
  const reader = consumer && (await inspectSession(root, consumer, request.delivery))
  return { snapshot, source, reader }
}

async function planTarget(
  { snapshot }: Awaited<ReturnType<typeof preflight>>,
  producer: SessionRef,
) {
  const result = await resolveCriterion(snapshot)
  check(result?.answer.authority === 'approved', 'Plans require an approved criterion')
  const { answer: found, view, scope } = result
  const { knowledge } = found
  const decision = view.items.find((item) => item.id === knowledge.decision)
  check(decision?.kind === 'decision' && !decision.stale, 'Approved decision unavailable')
  const target: PlanTarget = {
    deliveryHash: digest(JSON.stringify(found.delivery)),
    session: producer.session,
    missionHash: producer.missionHash,
    criterion: found.criterion,
    revision: found.revision,
    item: knowledge.item,
    decision: knowledge.decision,
    ruleDigest: knowledge.digest,
    decisionDigest: decision.digest,
    knowledgeRevision: knowledge.revision,
  }
  return { target, scope }
}

function sourceFiles(map: string | undefined, request: string | undefined, grants: string[]) {
  check(map && request, 'Expected MAP.json REQUEST.json GRANT.json')
  return { map: relativeSource(map), request: relativeSource(request), roots: sourceRoots(grants) }
}

function checkedToken(value: string | undefined) {
  check(
    typeof value === 'string' && value.length > 0 && value.length <= 4096,
    'Expected product-map plan-record MAP.json REQUEST.json GRANT.json TOKEN [alias=directory ...]',
  )
  check(/^[\x21-\x7e]+$/.test(value), 'Invalid plan token')
  return value
}

async function plannedEvent(root: string, args: string[]) {
  const [map, request, grantFile, ...rest] = args
  check(grantFile, 'Expected MAP.json REQUEST.json GRANT.json')
  const grant = parseRecordGrant(await readMapJson(root, relativeSource(grantFile)))
  return { grant, rest, files: (grants: string[]) => sourceFiles(map, request, grants) }
}

async function resolveEvent(root: string, grant: RecordGrant, files: Files) {
  const checked = await preflight(root, files, grant.producer)
  const riskDigest = checked.source.risks.get(grant.risk)
  check(typeof riskDigest === 'string', 'Unknown or ambiguous planned risk')
  const { target, scope } = await planTarget(checked, grant.producer)
  const event: PlanEvent = { ...target, actor: grant.actor, risk: grant.risk, riskDigest }
  const verifySource = () =>
    check(
      checked.source.current().get(grant.risk) === riskDigest,
      'Planned risk changed during handoff',
    )
  return { scope, event, verifySource }
}

/** Preview one planned risk handoff; it never writes and returns a token pinning the view. */
async function previewCommand(root: string, args: string[]) {
  const { grant, rest, files } = await plannedEvent(root, args)
  const { scope, event } = await resolveEvent(root, grant, files(rest))
  const token = previewPlan(root, scope, event)
  return { schema: 1 as const, status: 'preview' as const, risk: event.risk, token }
}

/** Record one previously previewed handoff after revalidating the token and current view. */
async function recordCommand(root: string, args: string[]) {
  const { grant, rest, files } = await plannedEvent(root, args)
  const [tokenArg, ...grants] = rest
  const token = checkedToken(tokenArg)
  const { scope, event, verifySource } = await resolveEvent(root, grant, files(grants))
  const { key, receipt, recordedAt } = recordPlan(root, scope, event, { token, verifySource })
  return { schema: 1 as const, status: 'recorded' as const, key, receipt, recordedAt }
}

/** List handoffs for a consumer, dropping and counting plans whose producer risk changed. */
async function listCommand(root: string, [map, request, grantFile, ...grants]: string[]) {
  check(grantFile, 'Expected product-map plans MAP.json REQUEST.json GRANT.json')
  const grant = parseReadGrant(await readMapJson(root, relativeSource(grantFile)))
  const files = sourceFiles(map, request, grants)
  const checked = await preflight(root, files, grant.producer, grant.consumer)
  const { target, scope } = await planTarget(checked, grant.producer)
  const plans: ListedPlan[] = []
  let stale = 0
  const rows = readPlans(root, scope, target)
  checked.reader?.current()
  const current = checked.source.current()
  for (const row of rows) {
    if (current.get(row.risk) !== row.riskDigest) {
      stale += 1
      continue
    }
    const { risk, key, receipt, recordedAt } = row
    plans.push({ risk, key, receipt, recordedAt })
  }
  return { schema: 1 as const, status: 'listed' as const, plans, stale }
}

/** Plan handoff subcommands supported by the product map. */
export type PlanMode = 'plan-preview' | 'plan-record' | 'plans'

/** Recognize a plan handoff subcommand. */
export function isPlanMode(value: string | undefined): value is PlanMode {
  return value === 'plan-preview' || value === 'plan-record' || value === 'plans'
}

/** Dispatch one opt-in plan handoff; only plan-record writes, and only to the plan store. */
export function planCommand(root: string, mode: PlanMode, args: string[]) {
  if (mode === 'plan-preview') return previewCommand(root, args)
  if (mode === 'plan-record') return recordCommand(root, args)
  return listCommand(root, args)
}
