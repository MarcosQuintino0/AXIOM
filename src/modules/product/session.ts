import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { loadMission } from '../../core/session/mission.js'
import { loadRunState } from '../../core/session/state.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import { digest } from '../../core/shared/hash.js'
import type { Mission, RunState } from '../../core/types.js'
import { allRuns, remaining } from '../planning.js'
import { hasReceipt } from './journal.js'
import type { ResolvedProduct } from './types.js'

/** Lifecycle of one mission folder, derived only from what is already on disk. */
type MissionPhase = 'prepared' | 'running' | 'interrupted' | 'closed' | 'recorded'

/** One explicit, recoverable item the operator must handle. Never an instruction to re-run. */
interface Pending {
  kind:
    | 'continue-session'
    | 'session-active'
    | 'budget-exhausted'
    | 'mission-changed'
    | 'report-missing'
    | 'receipt-missing'
    | 'knowledge-unavailable'
    | 'session-unreadable'
  next: 'continue' | 'wait' | 'close' | 'new-folder' | 'none'
}

/** Facts read from disk. `receipt` is null when the private collection cannot be read. */
export interface SessionFacts {
  state: RunState | null
  unreadable?: boolean
  mission: Mission
  missionHash: string
  locked: boolean
  report: 'sealed' | 'mismatch' | 'missing' | 'none'
  receipt: boolean | 'disabled' | null
  knowledge: 'available' | 'unavailable'
}

/** Read-only view of an existing session. Resuming never opens, reserves or closes anything. */
export interface SessionView {
  phase: MissionPhase
  session: string | null
  sameMission: boolean
  evidence: { runs: number; hypotheses: number; steps: number }
  budget: {
    reservation: 'reused' | 'none'
    remaining: { runs: number; steps: number; seconds: number; tokens: number | null } | null
    exhausted: boolean
    unavailable?: true
  }
  report: { path: string; sealed: boolean } | null
  pending: Pending[]
  chargesAgain: false
  executionStarted: false
}

function budgetOf(facts: SessionFacts): SessionView['budget'] {
  const { state, mission } = facts
  if (!state) return { reservation: 'none', remaining: null, exhausted: false }
  if (state.closed) return { reservation: 'reused', remaining: null, exhausted: true }
  try {
    const left = remaining({ mission, state })
    const { runs, steps, seconds, tokens } = left
    return {
      reservation: 'reused',
      remaining: { runs, steps, seconds, tokens },
      exhausted: left.stop,
    }
  } catch {
    return { reservation: 'reused', remaining: null, exhausted: true, unavailable: true }
  }
}

function phaseOf(facts: SessionFacts, hasEvidence: boolean): MissionPhase {
  const { state } = facts
  if (!state) return 'prepared'
  if (state.closed) return facts.receipt === true ? 'recorded' : 'closed'
  if (facts.locked) return 'running'
  return hasEvidence ? 'interrupted' : 'prepared'
}

function pendingOf(facts: SessionFacts, phase: MissionPhase, exhausted: boolean): Pending[] {
  const pending: Pending[] = []
  const add = (kind: Pending['kind'], next: Pending['next']) => pending.push({ kind, next })
  if (facts.unreadable) add('session-unreadable', 'new-folder')
  const changed = facts.state !== null && facts.state.missionHash !== facts.missionHash
  if (changed) add('mission-changed', 'new-folder')
  else if (phase === 'running') add('session-active', 'wait')
  else if (phase === 'interrupted') {
    if (exhausted) add('budget-exhausted', 'close')
    else add('continue-session', 'continue')
  }
  return pending.concat(closurePending(facts, phase))
}

function closurePending(facts: SessionFacts, phase: MissionPhase): Pending[] {
  const pending: Pending[] = []
  const add = (kind: Pending['kind'], next: Pending['next']) => pending.push({ kind, next })
  if (phase === 'closed' || phase === 'recorded') {
    if (facts.report !== 'sealed') add('report-missing', 'none')
    if (facts.receipt === false) add('receipt-missing', 'none')
  }
  if (
    facts.state &&
    (facts.knowledge === 'unavailable' || (facts.state.closed && facts.receipt === null))
  )
    add('knowledge-unavailable', 'none')
  return pending
}

/**
 * Describe a session without side effects. A mission edited after evidence is never reused,
 * a closed session is never closed again, and resuming twice yields the same view.
 */
export function describeSession(facts: SessionFacts, root: string): SessionView {
  const { state } = facts
  const runs = state ? allRuns(state) : []
  const evidence = {
    runs: runs.length,
    hypotheses: state?.hypotheses.length ?? 0,
    steps: runs.reduce((total, run) => total + run.steps, 0),
  }
  const phase = phaseOf(facts, evidence.runs + evidence.hypotheses > 0)
  const budget = budgetOf(facts)
  return {
    phase,
    session: state?.id ?? null,
    sameMission: !state || state.missionHash === facts.missionHash,
    evidence,
    budget,
    report:
      facts.report === 'none'
        ? null
        : { path: join(root, '.qa', 'report.json'), sealed: facts.report === 'sealed' },
    pending: budget.unavailable
      ? [{ kind: 'session-unreadable', next: 'new-folder' }]
      : pendingOf(facts, phase, budget.exhausted),
    chargesAgain: false,
    executionStarted: false,
  }
}

function reportStatus(dir: string, state: RunState): SessionFacts['report'] {
  if (!state.closed) return 'none'
  try {
    const file = join(dir, 'report.json')
    const stat = lstatSync(file, { throwIfNoEntry: false })
    if (!stat?.isFile() || stat.size > 8 * 1024 * 1024 || stat.nlink !== 1) return 'missing'
    return digest(readFileSync(file)) === state.reportHash ? 'sealed' : 'mismatch'
  } catch {
    return 'missing'
  }
}

function receiptOf(product: ResolvedProduct, state: RunState): boolean | 'disabled' | null {
  if (!state.closed) return null
  try {
    if (!lstatSync(product.home).isDirectory()) return null
  } catch {
    return null
  }
  if (product.profile.access !== 'record') return 'disabled'
  return hasReceipt(product, state)
}

/** Only an interrupted session of the same mission, unlocked and within budget, can continue. */
export function canContinue({ phase, pending }: SessionView): boolean {
  return phase === 'interrupted' && pending[0]?.next === 'continue'
}

/** Session facts on disk, before the outcome of the knowledge lookup is known. */
type StoredSession = Omit<SessionFacts, 'knowledge'>

/** Read the mission folder's session, if any, without creating `.qa` or taking the lock. */
function readFacts(product: ResolvedProduct): StoredSession {
  const { root } = product
  const dir = join(root, '.qa')
  const { mission, hash } = loadMission(join(root, 'mission.json'))
  check(isDeepStrictEqual(mission, product.mission), 'Mission changed during resume')
  const base = { mission, missionHash: hash }
  const absent = { ...base, state: null, locked: false, report: 'none', receipt: null } as const
  const file = join(dir, 'state.json')
  if (!existsSync(file)) return absent
  let state: RunState
  try {
    state = loadRunState(file, hash)
  } catch {
    return { ...absent, unreadable: true }
  }
  return {
    ...base,
    state,
    locked: existsSync(join(dir, 'lock')),
    report: reportStatus(dir, state),
    receipt: receiptOf(product, state),
  }
}

/** Freeze the budget at the same instant for the query and the operator's next step. */
export function readSession(product: ResolvedProduct): SessionView {
  return describeSession({ ...readFacts(product), knowledge: 'available' }, product.root)
}

/** Report a failed lookup without re-reading state or counting a second interval of time. */
export function unavailableKnowledge(view: SessionView): SessionView {
  if (view.session === null || view.budget.unavailable) return view
  if (view.pending.some(({ kind }) => kind === 'knowledge-unavailable')) return view
  return { ...view, pending: [...view.pending, { kind: 'knowledge-unavailable', next: 'none' }] }
}
