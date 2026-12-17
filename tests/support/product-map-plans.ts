import assert from 'node:assert/strict'
import { join } from 'node:path'
import type { TestContext } from 'node:test'

import { main } from '../../src/cli.js'
import { read, save } from '../../src/core/persistence/json.js'
import { withRun } from '../../src/core/session/transaction.js'
import type { Mission, RunState } from '../../src/core/types.js'
import { plan } from '../../src/modules/planning.js'
import type { RiskInput } from '../../src/modules/planning/types.js'
import { present } from './fixtures.js'
import { criterionWorkspace } from './product-map-criterion.js'
import { delivery, sessionFixture } from './product-map-evidence.js'

/** Answer printed by `product-map plan-preview`. */
export interface PlanPreview {
  schema: 1
  status: 'preview'
  risk: string
  token: string
}

/** Answer printed by `product-map plan-record`. */
export interface PlanReceipt {
  schema: 1
  status: 'recorded'
  key: string
  receipt: string
  recordedAt: string
}

/** Answer printed by `product-map plans`. */
export interface PlanListing {
  schema: 1
  status: 'listed'
  plans: { risk: string; key: string; receipt: string; recordedAt: string }[]
  stale: number
}

/** Named QA session as cited by a plan grant. */
export interface SessionIdentity {
  path: string
  session: string
  missionHash: string
}

/** Mission of a non-blind QA session declared for the exact synthetic delivery. */
export const openMission: Partial<Mission> = { blind: false, mapDelivery: delivery }

/** Planned risk registered by the producer session. */
export const plannedRisk: RiskInput = {
  title: 'Saved total lost after a fresh read',
  reason: 'Customers would pay a stale cart amount',
  priority: 'high',
  area: 'Cart',
}

/** Second, unrelated planned risk of the producer session. */
export const otherRisk: RiskInput = {
  title: 'Discount applied twice on save',
  reason: 'Double discount changes the saved amount',
  priority: 'medium',
  area: 'Cart',
}

/** Operator identifier carried by the grant; it must never be printed. */
const actor = 'investigator-2'

const grantFile = 'plan-grant.json'

/** Register planned risks in a session through the regular planning command. */
async function planRisks(folder: string, risks: RiskInput[] = [plannedRisk, otherRisk]) {
  await withRun(folder, 'plan', (ctx) => plan(ctx, { auto: false, risks }))
}

/** Identity of the session stored below `root/path`. */
function identity(root: string, path: string): SessionIdentity {
  const state = read<RunState>(join(root, path, '.qa', 'state.json'))
  return { path, session: state.id, missionHash: state.missionHash }
}

/** Create a further named session inside the workspace, optionally with planned risks. */
export async function namedSession(
  t: TestContext,
  root: string,
  path: string,
  mission: Partial<Mission> = openMission,
  risks: RiskInput[] = [],
) {
  const folder = await sessionFixture(t, mission, join(root, path))
  if (risks.length) await planRisks(folder.root, risks)
  return { ...folder, identity: identity(root, path) }
}

/** Replace a stored risk in a session state and return a function that restores the original. */
export function editRisk(file: string, id: string, change: (risk: object) => object | undefined) {
  const original = read<RunState>(file)
  const state = read<RunState>(file)
  const risks = present(state.candidates)
  const index = risks.findIndex((risk) => risk.id === id)
  const edited = change(present(risks[index]))
  state.candidates = edited
    ? risks.map((risk, at) => (at === index ? { ...risk, ...edited } : risk))
    : risks.filter((_, at) => at !== index)
  save(file, state)
  return () => save(file, original)
}

/**
 * Criterion workspace whose producer session (`receipt`) has two planned risks and whose
 * consumer session (`consumer`) is a distinct, non-blind session of the same delivery.
 */
export async function planWorkspace(t: TestContext) {
  const workspace = await criterionWorkspace(t, openMission)
  await planRisks(workspace.session.root)
  const consumer = await namedSession(t, workspace.root, 'consumer')
  const producer = identity(workspace.root, 'receipt')
  const grants = grantBuilders(producer, consumer.identity)
  return { ...workspace, producer, consumer, ...grants, ...commands(workspace, grants) }
}

type Changes = Record<string, unknown>

/** Builders of valid record and read grants, overridden field by field. */
function grantBuilders(producer: SessionIdentity, consumer: SessionIdentity) {
  const base = { schema: 1, blind: false, actor, producer }
  return {
    recordGrant: (changes: Changes = {}) => ({ ...base, access: 'record', risk: 'R1', ...changes }),
    readGrant: (changes: Changes = {}) => ({ ...base, access: 'read', consumer, ...changes }),
  }
}

/** CLI wrappers that write the operator inputs and run one plan subcommand. */
function commands(
  workspace: Awaited<ReturnType<typeof criterionWorkspace>>,
  { recordGrant, readGrant }: ReturnType<typeof grantBuilders>,
) {
  /** Write the map, the request and the grant exactly as the operator would supply them. */
  const prepare = (grant: object, request: Changes = {}) => {
    save(join(workspace.root, 'map.json'), workspace.map)
    save(join(workspace.root, 'request.json'), { ...workspace.request, ...request })
    save(join(workspace.root, grantFile), grant)
  }
  /** Run one plan subcommand against the files written by `prepare`. */
  const invoke = <T>(command: string, extra: string[] = []) =>
    main<T>(workspace.root, [
      'product-map',
      command,
      'map.json',
      'request.json',
      grantFile,
      ...extra,
    ])
  const planPreview = (changes: Changes = {}) => {
    prepare(recordGrant(changes))
    return invoke<PlanPreview>('plan-preview')
  }
  const planRecord = (token: string, changes: Changes = {}) => {
    prepare(recordGrant(changes))
    return invoke<PlanReceipt>('plan-record', [token])
  }
  const planList = (changes: Changes = {}) => {
    prepare(readGrant(changes))
    return invoke<PlanListing>('plans')
  }
  /** Preview and record one risk with the same grant. */
  const planHandoff = async (changes: Changes = {}) =>
    planRecord((await planPreview(changes)).token, changes)
  return { prepare, invoke, planPreview, planRecord, planList, planHandoff }
}

/** Order a listing by risk identifier so comparisons do not depend on storage order. */
export function byRisk(listing: PlanListing): PlanListing {
  return { ...listing, plans: [...listing.plans].sort((a, b) => a.risk.localeCompare(b.risk)) }
}

/** Every string value nested in a CLI answer. */
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings)
  return []
}

/** A plan answer never exposes risk text, the actor, session paths, file names or the root. */
export function assertPlanPrivate(answer: object, root: string) {
  const details = [
    String(plannedRisk.title),
    String(plannedRisk.reason),
    String(otherRisk.title),
    actor,
    grantFile,
    'map.json',
    root,
    root.replaceAll('\\', '/'),
  ]
  for (const value of strings(answer)) {
    for (const detail of details) assert.ok(!value.includes(detail), 'Answer leaked ' + detail)
    assert.ok(!['receipt', 'consumer'].includes(value), 'Answer leaked a session path')
  }
}

/** The answer of a listing with no current plan. */
export const emptyListing: PlanListing = { schema: 1, status: 'listed', plans: [], stale: 0 }

/** The listed form of a recorded receipt for a risk. */
export function listed(risk: string, { key, receipt, recordedAt }: PlanReceipt) {
  return { risk, key, receipt, recordedAt }
}
