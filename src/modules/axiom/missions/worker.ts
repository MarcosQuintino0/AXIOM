import { setTimeout as sleep } from 'node:timers/promises'

import { agentReviewStep } from './agent-review.js'
import { analyseStep, assessStep, planStep, usesAgents } from './agent-steps.js'
import { AgentStop, CallStopped } from './agent-turn.js'
import { StaleSession } from './store.js'
import { type Attempt, findAttempt, loadAttempt, patchAttempt } from './store-attempts.js'
import { casesOf, interruptAdvice, receiveGuidance, saveCase } from './store-records.js'
import { EnvironmentChanged, LostAnswer, Unsettled } from './tools.js'
import { needsBase, reserve } from './worker-base.js'
import {
  applyWish,
  finish,
  Halt,
  type Job,
  log,
  now,
  type Ports,
  sameEnvironment,
} from './worker-context.js'
import { reviewStep, verdictStep } from './worker-review.js'
import { runStep } from './worker-run.js'
import { type Commit, readingStep } from './worker-steps.js'

function overTime(attempt: Attempt): boolean {
  return attempt.phase !== 'verdict' && attempt.usedMs >= attempt.team.limitMinutes * 60_000
}

function endEarly(ports: Ports, attempt: Attempt, reason: 'time-limit' | 'environment-changed') {
  const text =
    reason === 'time-limit'
      ? 'O tempo da tentativa acabou. A evidência foi mantida, sem conclusão.'
      : 'A versão ou a geração do laboratório mudou. A tentativa parou sem conclusão.'
  finish(ports, attempt, { status: 'ended', outcome: 'unknown', reason })
  log(ports, attempt, 'Motor', text)
}

/** The safe point between steps. Returns the attempt only when another step may start. */
function boundary(ports: Ports, id: string, session: number): Attempt | undefined {
  return ports.store.owned(id, session, () => {
    const attempt = loadAttempt(ports.store, id)
    if (attempt.status !== 'running' && attempt.status !== 'recovering') return undefined
    if (attempt.wish !== '') applyWish(ports, attempt, attempt.wish)
    else if (overTime(attempt)) endEarly(ports, attempt, 'time-limit')
    else if (!sameEnvironment(ports, attempt)) endEarly(ports, attempt, 'environment-changed')
    else if (needsBase(attempt.phase) && !reserve(ports.store, attempt))
      patchAttempt(ports.store, id, { status: 'queued', waitingFor: 'base' })
    else {
      if (receiveGuidance(ports.store, id, now(ports), attempt.phase) > 0)
        log(ports, attempt, 'Motor', 'Orientação recebida nesta etapa.')
      return attempt
    }
    return undefined
  })
}

/** Phases of a real investigation that ask an agent. The others are the same of the engine. */
function agentStep(ports: Ports, job: Job, attempt: Attempt): Promise<Commit> | undefined {
  if (!usesAgents(attempt)) return undefined
  if (attempt.phase === 'run')
    return runStep(ports, job, attempt, () => assessStep(ports, job, attempt))
  if (attempt.phase === 'review') return agentReviewStep(ports, job, attempt)
  // A retest repeats the plan of its origin, so nobody writes another one.
  if (attempt.kind === 'retest') return undefined
  if (attempt.phase === 'impact') return analyseStep(ports, job, attempt)
  return attempt.phase === 'plan' ? planStep(ports, job, attempt) : undefined
}

async function perform(ports: Ports, job: Job, attempt: Attempt): Promise<Commit> {
  const asked = agentStep(ports, job, attempt)
  if (asked) return asked
  if (attempt.phase === 'run') return runStep(ports, job, attempt)
  if (attempt.phase === 'review') return reviewStep(ports, job, attempt)
  if (attempt.phase === 'verdict') return verdictStep(ports, attempt)
  return readingStep(ports, job, attempt)
}

/** Commit a step only when the laboratory is still the one pinned by the attempt. */
function settle(ports: Ports, attempt: Attempt, commit: Commit, elapsed: number): void {
  ports.store.owned(attempt.id, attempt.session, () => {
    const fresh = loadAttempt(ports.store, attempt.id)
    patchAttempt(ports.store, attempt.id, {
      usedMs: fresh.usedMs + elapsed,
      status: 'running',
    })
    if (sameEnvironment(ports, fresh)) commit()
    else endEarly(ports, fresh, 'environment-changed')
  })
}

/** Returns the session that goes on, or undefined when this worker must stop. */
function recover(
  ports: Ports,
  attempt: Attempt,
  error: unknown,
  elapsed: number,
): number | undefined {
  const { id, session } = attempt
  if (error instanceof Halt || error instanceof StaleSession) return undefined
  return ports.store.owned(id, session, () => {
    const usedMs = loadAttempt(ports.store, id).usedMs + elapsed
    patchAttempt(ports.store, id, { usedMs })
    // The boundary applies what stopped the step: a pause, a cancellation or another version.
    if (error instanceof CallStopped || error instanceof EnvironmentChanged) return session
    if (error instanceof AgentStop) {
      finish(ports, attempt, { status: 'ended', outcome: 'unknown', reason: error.reason })
      log(ports, attempt, 'Motor', `${error.message} A evidência foi mantida, sem conclusão.`)
      return undefined
    }
    if (error instanceof LostAnswer) {
      patchAttempt(ports.store, id, { session: session + 1, status: 'recovering' })
      const text = 'A conexão caiu antes da resposta. O efeito ainda é desconhecido.'
      log(ports, attempt, 'Motor', text)
      return session + 1
    }
    if (error instanceof Unsettled) {
      const row = casesOf(ports.store, id).find((entry) => entry.caseId === error.caseId)
      if (row) saveCase(ports.store, id, { ...row, salt: row.salt + 1 })
      const text = `${error.caseId}: a simultaneidade se perdeu. O caso recomeça com dados novos.`
      log(ports, attempt, 'Motor', text)
      return session
    }
    finish(ports, attempt, { status: 'error', outcome: undefined, reason: 'error' })
    log(ports, attempt, 'Motor', 'A execução parou por um erro inesperado.')
    return undefined
  })
}

async function turn(ports: Ports, job: Job, attempt: Attempt): Promise<number | undefined> {
  const started = ports.clock()
  try {
    const commit = await perform(ports, job, attempt)
    settle(ports, attempt, commit, ports.clock() - started)
    return attempt.session
  } catch (error) {
    return recover(ports, attempt, error, ports.clock() - started)
  }
}

async function steps(ports: Ports, job: Job): Promise<void> {
  let session: number | undefined = job.session
  ports.store.owned(job.id, session, () => interruptAdvice(ports.store, job.id))
  while (session !== undefined && !job.halted()) {
    const attempt = boundary(ports, job.id, session)
    if (!attempt) return
    session = await turn(ports, job, attempt)
    if (session !== undefined && findAttempt(ports.store, job.id)?.status !== 'ended') {
      const start = ports.clock()
      await sleep(ports.delay, undefined, { signal: job.signal }).catch(() => undefined)
      const elapsed = Math.max(0, ports.clock() - start)
      if (elapsed && !job.halted())
        ports.store.owned(job.id, session, () => {
          ports.store.run('UPDATE attempts SET usedMs=usedMs+? WHERE id=?', elapsed, job.id)
        })
    }
  }
}

/** An error outside a step must not leave the attempt running and holding its base. */
function abandon(ports: Ports, id: string): void {
  ports.store.transaction(() => {
    const attempt = loadAttempt(ports.store, id)
    if (attempt.status !== 'running' && attempt.status !== 'recovering') return
    finish(ports, attempt, { status: 'error', outcome: undefined, reason: 'error' })
    log(ports, attempt, 'Motor', 'A execução parou por um erro inesperado.')
  })
}

/** Run one attempt, step by step, until it ends, waits or loses its session. */
export async function work(ports: Ports, job: Job): Promise<void> {
  // The queue registers the worker before its first write.
  await Promise.resolve()
  try {
    await steps(ports, job)
  } catch (error) {
    if (!(error instanceof StaleSession)) abandon(ports, job.id)
  }
}
