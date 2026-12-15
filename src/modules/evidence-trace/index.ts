import { requireThat as check } from '../../core/shared/assertions.js'
import type { RunContext } from '../../core/types.js'
import { findingId } from '../lifecycle/evidence.js'
import { declarations, type EvidenceTrace, label, step, type TraceStep } from './contract.js'
import { traceReport } from './report.js'
import { runProofs, traceCriteria } from './runs.js'
import { readOnlySession } from './session.js'

export type { Evidence, EvidenceGap, EvidenceTrace, TraceStep } from './contract.js'

function recordedChoices({ state, mission }: RunContext): TraceStep[] {
  const choices = [
    step('request', 'mission.json', state.opened, {
      facts: { request: label(mission.prompt), mode: mission.mode },
    }),
  ]
  for (const [index, risk] of (state.candidates ?? []).entries()) {
    const { id, source, title, priority, reason, at } = risk
    const complete = [id, source, title, priority, reason].every((value) => label(value))
    choices.push(
      step('risk', '.qa/state.json#candidates/' + index, at, {
        facts: {
          id: label(id),
          source: label(source),
          title: label(title),
          priority: label(priority),
          reason: label(reason),
        },
        issues: complete ? [] : ['incomplete-risk'],
      }),
    )
  }
  for (const [index, decision] of (state.coverage?.decisions ?? []).entries()) {
    const { id, action, subject, reason, considered, at } = decision
    const alternatives = declarations(considered)
    const complete = alternatives && [id, action, subject, reason].every((value) => label(value))
    choices.push(
      step('decision', '.qa/state.json#coverage/decisions/' + index, at, {
        facts: {
          id: label(id),
          action: label(action),
          subject: label(subject),
          reason: label(reason),
          considered: alternatives,
        },
        issues: complete ? [] : ['incomplete-decision'],
      }),
    )
  }
  return choices
}

function replay(ctx: RunContext, selected?: string): EvidenceTrace {
  const { state } = ctx
  const decisions = recordedChoices(ctx)
  const proofs = runProofs(ctx, decisions)
  for (const [index, event] of state.events.entries()) {
    const { command, status, at } = event
    decisions.push(
      step('command', '.qa/state.json#events/' + index, at, {
        facts: { command: label(command), status: label(status) },
      }),
    )
  }
  decisions.push(...traceCriteria(ctx, proofs))
  const evidence = traceReport(ctx, proofs, decisions, selected)
  const timeline = decisions
    .flatMap(({ at, ref, stage }) => (at ? [{ at, ref, stage }] : []))
    .sort((left, right) => Date.parse(left.at) - Date.parse(right.at))
  const gaps = decisions.flatMap(({ stage, ref, issues }) =>
    issues.map((code) => ({ stage, ref, code })),
  )
  return {
    schema: 1,
    session: label(state.id),
    missionHash: state.missionHash,
    reportHash: label(state.reportHash) || null,
    decisions,
    timeline,
    evidence,
    gaps,
    firstGap: gaps[0] ?? null,
  }
}

/** Read an existing lab session without acquiring a write lock, executing plans or updating history. */
export function readEvidenceTrace(folder: string, finding?: string): EvidenceTrace {
  check(finding === undefined || findingId.test(finding), 'Expected a finding ID such as F1')
  return readOnlySession(folder, (ctx) => replay(ctx, finding))
}
