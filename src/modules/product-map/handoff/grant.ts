import { identifier } from '../../../context/knowledge/validation.js'
import { scopedPath } from '../../../context/safety.js'
import type { Delivery } from '../../../contracts/product-map.js'
import { isRecord, requireThat as check } from '../../../core/shared/assertions.js'
import type { RunContext } from '../../../core/types.js'
import { readOnlySession } from '../../evidence-trace/session.js'
import { canonicalDigest } from '../../scenario.js'
import { sameDelivery } from '../engine/delivery.js'
import { relativeSource } from '../files.js'
import { fields, label, parseDelivery } from '../validation.js'

const sha256 = /^[a-f0-9]{64}$/

/** A named QA session selected by the operator; the path is relative to the QA root. */
export interface SessionRef {
  path: string
  session: string
  missionHash: string
}

/** Operator grant that allows previewing or recording one planned risk of a producer session. */
export interface RecordGrant {
  access: 'record'
  actor: string
  producer: SessionRef
  risk: string
}

/** Operator grant that allows a consumer session to list plans handed off by a producer. */
export interface ReadGrant {
  access: 'read'
  actor: string
  producer: SessionRef
  consumer: SessionRef
}

/** Current digest of each producer risk; `null` marks an ambiguous duplicated ID. */
export type RiskDigests = ReadonlyMap<string, string | null>

function identity(value: unknown) {
  check(identifier(value), 'Expected a plain identifier')
  return value
}

function sessionRef(value: unknown): SessionRef {
  const raw = fields(value, 'path session missionHash')
  const missionHash = label(raw.missionHash)
  check(sha256.test(missionHash), 'Expected a sha256 mission hash')
  return { path: relativeSource(raw.path), session: label(raw.session), missionHash }
}

function grantHeader(value: unknown, extra: string, access: 'record' | 'read') {
  const raw = fields(value, 'schema blind access actor producer ' + extra)
  check(raw.schema === 1, 'Expected plan grant schema 1')
  check(raw.blind === false, 'Blind or unspecified grants cannot hand off plans')
  check(raw.access === access, 'Expected plan grant access ' + access)
  return { raw, actor: identity(raw.actor), producer: sessionRef(raw.producer) }
}

/** Parse the closed grant used by plan-preview and plan-record. */
export function parseRecordGrant(value: unknown): RecordGrant {
  const { raw, actor, producer } = grantHeader(value, 'risk', 'record')
  return { access: 'record', actor, producer, risk: identity(raw.risk) }
}

/** Parse the closed grant used by plans; a read grant never names a risk. */
export function parseReadGrant(value: unknown): ReadGrant {
  const { raw, actor, producer } = grantHeader(value, 'consumer', 'read')
  return { access: 'read', actor, producer, consumer: sessionRef(raw.consumer) }
}

function validateMission({ mission, state }: RunContext, ref: SessionRef, delivery: Delivery) {
  check(mission.blind === false, 'Only explicitly non-blind missions can hand off plans')
  check(mission.authorized === true, 'Only authorized QA sessions can hand off plans')
  check(
    state.id === ref.session && state.missionHash === ref.missionHash,
    'Session identity mismatch',
  )
  check(
    mission.project === delivery.product &&
      mission.version === delivery.version &&
      mission.environment === delivery.environment,
    'Mission delivery mismatch',
  )
  check(
    mission.mapDelivery !== undefined && sameDelivery(parseDelivery(mission.mapDelivery), delivery),
    'Mission delivery mismatch',
  )
}

function riskDigests({ state }: RunContext): RiskDigests {
  const candidates: readonly unknown[] = state.candidates ?? []
  check(Array.isArray(candidates), 'Invalid session risks')
  const digests = new Map<string, string | null>()
  for (const risk of candidates) {
    check(isRecord(risk) && typeof risk.id === 'string', 'Invalid session risk')
    digests.set(risk.id, digests.has(risk.id) ? null : canonicalDigest(risk))
  }
  return digests
}

/**
 * Validate a granted session without locking it and return the digests of its current risks.
 * The mission is checked before any risk is read, so blind sessions never reach knowledge.
 */
export async function inspectSession(root: string, ref: SessionRef, delivery: Delivery) {
  const folder = await scopedPath(root, ref.path)
  const current = () =>
    readOnlySession(folder, (ctx) => {
      validateMission(ctx, ref, delivery)
      return riskDigests(ctx)
    })
  return { risks: current(), current }
}
