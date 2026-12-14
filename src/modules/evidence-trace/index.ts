import { lstatSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { checkOutput } from '../../core/persistence/artifacts.js'
import { policy } from '../../core/policy.js'
import { loadMission } from '../../core/session/mission.js'
import { loadRunState } from '../../core/session/state.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import { digest } from '../../core/shared/hash.js'
import type { RunContext } from '../../core/types.js'
import { findingId } from '../lifecycle/evidence.js'
import { declarations, type EvidenceTrace, label, step, type TraceStep } from './contract.js'
import { traceReport } from './report.js'
import { runProofs, traceCriteria } from './runs.js'

export type { Evidence, EvidenceGap, EvidenceTrace, TraceStep } from './contract.js'

function sessionSeal(root: string) {
  const dir = join(root, '.qa')
  checkOutput(root, true)
  checkOutput(dir, true)
  check(!lstatSync(join(dir, 'lock'), { throwIfNoEntry: false }), 'Session is busy')
  return [join(root, 'mission.json'), join(dir, 'state.json')]
    .map((file) => {
      checkOutput(file)
      return digest(readFileSync(file))
    })
    .join('.')
}

function openSession(root: string): RunContext {
  const dir = join(root, '.qa')
  const { mission, hash } = loadMission(join(root, 'mission.json'))
  policy(mission)
  const state = loadRunState(join(dir, 'state.json'), hash)
  check(state.missionHash === hash, 'Session does not match the mission')
  check(!!label(state.id), 'Missing session identity')
  return {
    state,
    mission,
    dir,
    root,
    flush() {
      throw new Error('Read-only session')
    },
  }
}

function recordedChoices({ state, mission }: RunContext): TraceStep[] {
  const choices = [
    step('request', 'mission.json', state.opened, {
      request: label(mission.prompt),
      mode: mission.mode,
    }),
  ]
  for (const [index, risk] of (state.candidates ?? []).entries()) {
    const { id, source, title, priority, reason, at } = risk
    const complete = [id, source, title, priority, reason].every((value) => label(value))
    choices.push(
      step(
        'risk',
        '.qa/state.json#candidates/' + index,
        at,
        {
          id: label(id),
          source: label(source),
          title: label(title),
          priority: label(priority),
          reason: label(reason),
        },
        complete ? [] : ['incomplete-risk'],
      ),
    )
  }
  for (const [index, decision] of (state.coverage?.decisions ?? []).entries()) {
    const { id, action, subject, reason, considered, at } = decision
    const alternatives = declarations(considered)
    const complete = alternatives && [id, action, subject, reason].every((value) => label(value))
    choices.push(
      step(
        'decision',
        '.qa/state.json#coverage/decisions/' + index,
        at,
        {
          id: label(id),
          action: label(action),
          subject: label(subject),
          reason: label(reason),
          considered: alternatives,
        },
        complete ? [] : ['incomplete-decision'],
      ),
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
        command: label(command),
        status: label(status),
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
  const root = resolve(folder)
  const seal = sessionSeal(root)
  const trace = replay(openSession(root), finding)
  check(sessionSeal(root) === seal, 'Session changed while reading')
  return trace
}
