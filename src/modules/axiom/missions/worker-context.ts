import type { Advisor } from '../advisor.js'
import type { ProofRecorder } from '../proofs/recorder.js'
import type { MissionAgents } from './agent-model.js'
import type { Catalog, Destination, Laboratory } from './model.js'
import { Interruption, type Store } from './store.js'
import { type Attempt, patchAttempt } from './store-attempts.js'
import { addEvent, questionState, release, saveQuestion } from './store-records.js'

/** What the parts of the engine share. */
export interface Ports {
  store: Store
  catalog: Catalog
  laboratory: Laboratory
  destination: Destination
  advisor: Advisor | undefined
  clock: () => number
  /** Pause between steps, in milliseconds. */
  delay: number
  allowAssistant: boolean
  /** Real agents, when the operator enabled them. */
  agents: MissionAgents | undefined
  /** Recorder of the evidence, when the capability is on. */
  proofs?: ProofRecorder
}

/** One worker of the queue: the attempt and the session that it owns. */
export interface Job {
  id: string
  session: number
  signal: AbortSignal
  /** The panel is closing, so the worker stops at the next safe point. */
  halted(): boolean
  /** Tell which case is being executed, or an empty string. */
  onCase(caseId: string): void
}

/** The panel closed in the middle of a step, which is left for the next start. */
export class Halt extends Interruption {}

/** Current time of the engine as ISO text. */
export const now = (ports: Ports) => new Date(ports.clock()).toISOString()

/** Record an event of the current phase, or of an informed one. */
export function log(
  ports: Ports,
  attempt: Pick<Attempt, 'id' | 'phase'>,
  source: string,
  text: string,
): void {
  addEvent(ports.store, attempt.id, { time: now(ports), phase: attempt.phase, source, text })
}

/** Whether the base still has the version and generation pinned by the attempt. */
export function sameEnvironment(ports: Ports, attempt: Attempt): boolean {
  const installed = ports.laboratory.installation(attempt.base)
  return installed.version === attempt.version && installed.generation === attempt.generation
}

/** End an attempt: nothing else runs, and its base and question are released. */
export function finish(
  ports: Ports,
  attempt: Attempt,
  end: Pick<Attempt, 'status' | 'outcome' | 'reason'>,
): void {
  ports.store.transaction(() => {
    patchAttempt(ports.store, attempt.id, {
      ...end,
      ended: now(ports),
      wish: '',
      waitingFor: '',
    })
    release(ports.store, attempt.id)
    if (questionState(ports.store, attempt.id)?.state === 'open')
      saveQuestion(ports.store, attempt.id, 'expired')
  })
}

/** Apply a pause or cancellation that was waiting for a safe point. */
export function applyWish(ports: Ports, attempt: Attempt, wish: 'pause' | 'cancel'): void {
  ports.store.transaction(() => {
    if (wish === 'cancel') {
      finish(ports, attempt, { status: 'cancelled', outcome: undefined, reason: 'cancelled' })
      log(ports, attempt, 'Motor', 'Tentativa cancelada.')
      return
    }
    patchAttempt(ports.store, attempt.id, { status: 'paused', wish: '', waitingFor: '' })
    release(ports.store, attempt.id)
    log(ports, attempt, 'Motor', 'Tentativa pausada.')
  })
}
