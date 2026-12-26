/* Gathers the evidence of exactly one attempt. A proof that does not match its result is left out. */
import { isDeepStrictEqual } from 'node:util'

import {
  type AttemptView,
  type CaseResult,
  type CaseView,
  type Outcome,
  Refusal,
} from '../../missions/model.js'
import type { Proof } from '../model.js'
import { protect } from '../protect.js'
import type { DeliveryDesk } from './model.js'

export type Vault = NonNullable<DeliveryDesk['proofs']>

export interface Execution {
  result: CaseResult
  /** Absent when this execution was not recorded. */
  proof: Proof | undefined
}
export interface GatheredCase {
  view: CaseView
  status: Outcome
  /** Written by the reviewer, outside of the plan. */
  extra: boolean
  executions: Execution[]
  /** The stored evidence was changed, or part of it was lost, so it supports nothing. */
  tampered: boolean
  /** The rules do not back what the case expected, so its difference is not a failure. */
  unsupported: boolean
}
export interface Material {
  attempt: AttemptView
  cases: GatheredCase[]
}

const outcomes = ['passed', 'failed'] as const

/** Executions of different attempts never mix, even with the same case and round. */
export function matches(attempt: AttemptView, result: CaseResult, proof: Proof): boolean {
  return (
    proof.state === 'complete' &&
    proof.attempt === attempt.id &&
    proof.version === attempt.version &&
    proof.generation === attempt.generation &&
    proof.caseId === result.caseId &&
    proof.role === result.role &&
    proof.round === result.round &&
    proof.evidenceDigest === result.digest
  )
}

/** The engine numbers the executions of each role from 1, without a gap. */
const hasGap = (results: CaseResult[]) =>
  (['executor', 'reviewer'] as const).some((role) => {
    const rounds = results.filter((result) => result.role === role).map(({ round }) => round)
    return rounds.toSorted((left, right) => left - right).some((round, at) => round !== at + 1)
  })

/**
 * Whether an attempt that ended has fewer executions than its conclusion needs. The engine only
 * ends after every case has a conclusion, and a planned failure needs a repetition. A case of
 * the reviewer is concluded again from its results, so a lost repetition leaves it open.
 */
function isIncomplete(view: CaseView, extra: boolean): boolean {
  const { status, results } = view
  if (status === 'unknown') return hasGap(results)
  if (status !== 'passed' && status !== 'failed') return true
  const agreed = results.filter((result) => result.status === status)
  const needed = status === 'failed' ? 2 : 1
  const own = extra ? agreed : agreed.filter((result) => result.role === 'executor')
  return own.length < needed || hasGap(results)
}

/** Cases of an attempt whose records were changed or lost, whatever happened to the media. */
function brokenCases(vault: Vault, attempt: AttemptView): Set<string> {
  const broken = new Set(vault.damaged(attempt.id))
  if (attempt.status !== 'ended') return broken
  const orphans = new Set(vault.orphans(attempt.id))
  const check = (view: CaseView, extra: boolean) => {
    // The engine may leave a proof without a result when the laboratory fails after a restart.
    // That planned case is recorded without a conclusion, so there is nothing to take away.
    const lost = orphans.has(view.spec.id) && (extra || view.status !== 'unknown')
    if (lost || isIncomplete(view, extra)) broken.add(view.spec.id)
  }
  for (const view of attempt.cases) check(view, false)
  for (const view of attempt.reviewCases ?? []) check(view, true)
  return broken
}

interface Records {
  proofs: Proof[]
  broken: Set<string>
}

function gather(attempt: AttemptView, view: CaseView, extra: boolean, records: Records) {
  const { proofs, broken } = records
  const executions = view.results.map((result) => ({
    result,
    proof: proofs.find((proof) => matches(attempt, result, proof)),
  }))
  // The mission checks the digest of every result and writes this sentence when one differs.
  const changed = `A evidência de ${view.spec.id} não confere`
  const tampered =
    broken.has(view.spec.id) ||
    attempt.limits.some((limit) => limit.startsWith(changed)) ||
    executions.some(
      ({ result, proof }) =>
        proof !== undefined && protect(proof.observed) !== protect(result.evidence.observed),
    )
  const unsupported = view.results.some(({ evidence }) => evidence.unsupported === true)
  const status =
    tampered || unsupported ? undefined : outcomes.find((outcome) => outcome === view.status)
  return { view, extra, executions, tampered, unsupported, status: status ?? ('unknown' as const) }
}

/** The vault, or a refusal when the capability is off. */
export function vaultOf(desk: DeliveryDesk): Vault {
  if (!desk.proofs) throw new Refusal('As provas não estão ligadas neste painel.')
  return desk.proofs
}

/** Everything that supports the delivery of an attempt. */
export function materialOf(desk: DeliveryDesk, id: string): Material | undefined {
  const attempt = desk.attempt(id)
  if (!attempt || !desk.proofs) return undefined
  return recordedMaterial(attempt, desk.proofs)
}

/** Apply the same checks to a screen and a delivery, even without a recording. */
export function recordedMaterial(attempt: AttemptView, vault?: Vault): Material {
  const records = {
    proofs: vault?.of(attempt.id) ?? [],
    broken: vault ? brokenCases(vault, attempt) : new Set<string>(),
  }
  return {
    attempt,
    cases: [
      ...attempt.cases.map((view) => gather(attempt, view, false, records)),
      ...(attempt.reviewCases ?? []).map((view) => gather(attempt, view, true, records)),
    ],
  }
}

/** The material of an attempt that must exist. */
export function needMaterial(desk: DeliveryDesk, id: string): Material {
  vaultOf(desk)
  const material = materialOf(desk, id)
  if (!material) throw new Refusal('Não encontrei essa investigação.')
  return material
}

/** Same rule, steps and checks. The reviewer numbers its cases again in every attempt. */
export function sameTest(one: GatheredCase, other: GatheredCase): boolean {
  const [left, right] = [one.view.spec, other.view.spec]
  if (left.rule !== right.rule) return false
  if (left.program === undefined && right.program === undefined) return left.id === right.id
  return isDeepStrictEqual(left.program, right.program)
}

/**
 * Failures that do not answer the ticket: the ones that only the reviewer found and, in a retest,
 * the ones that had not failed before. A reviewer that repeats a planned failure adds nothing.
 */
export function additionalFailures(material: Material, origin: Material | undefined): string[] {
  const failed = material.cases.filter((item) => item.status === 'failed')
  const planned = failed.filter((item) => !item.extra)
  // Nobody knows whether a case with altered evidence had failed, so it is not a new finding.
  const before = origin?.cases.filter((item) => item.status === 'failed' || item.tampered)
  return failed
    .filter((item) =>
      item.extra
        ? !planned.some((other) => sameTest(item, other))
        : before !== undefined &&
          // A retest repeats what only the reviewer had found, with a number of the plan.
          !before.some(
            (other) => other.view.spec.id === item.view.spec.id || sameTest(item, other),
          ),
    )
    .map((item) => item.view.spec.id)
}

/** Cases of the reviewer that ended without a conclusion: neither a failure nor an approval. */
export const openReviews = ({ cases }: Material): string[] =>
  cases.filter((item) => item.extra && item.status === 'unknown').map(({ view }) => view.spec.id)

/**
 * Whether the rules back every check of the case. The engine cautions about each check of a
 * program that they do not back, even when another check of the same case proves a defect.
 */
export const backed = (item: GatheredCase): boolean =>
  item.view.spec.program === undefined ||
  item.executions.every(({ result }) => result.evidence.caution === undefined)

/** Executions that support the status of the case. */
export const supporting = ({ status, executions }: GatheredCase) =>
  executions.filter(({ result }) => result.status === status)

/**
 * The only execution that the report shows by default: its values, steps and pictures belong to
 * the same records. It is the first one that supports the status, as in the report of the mission.
 * Without a conclusion, it is the one that the note of the case talks about.
 */
export function shownExecution(item: GatheredCase): Execution | undefined {
  const { note } = item.view
  const told = item.executions.find(({ result: { evidence } }) => {
    const reason = evidence.inconclusive ?? evidence.caution
    return reason !== undefined && note.includes(reason)
  })
  const [first] = item.status === 'unknown' ? [told] : supporting(item)
  return first ?? item.executions[0]
}

/**
 * Whether two or more executions, each one with its own data, reached the same conclusion and
 * none disagreed. A case that the rules do not back has no conclusion to confirm.
 */
export function confirmed({ attempt }: Material, item: GatheredCase): boolean {
  return (
    attempt.status === 'ended' &&
    item.status !== 'unknown' &&
    item.executions.length > 1 &&
    supporting(item).length === item.executions.length &&
    new Set(item.executions.map(({ result }) => result.evidence.subject)).size > 1
  )
}
