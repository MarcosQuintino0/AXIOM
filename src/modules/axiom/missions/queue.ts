import { allAttempts, type Attempt, patchAttempt } from './store-attempts.js'
import { holderOf } from './store-records.js'
import { work } from './worker.js'
import { needsBase, reserve, resourceOf } from './worker-base.js'
import type { Ports } from './worker-context.js'

const WORKERS = 2

interface Holding {
  done: Promise<void>
  abort: AbortController
  caseId: string
}

/** At most two workers, fed in order of creation. */
export class Queue {
  private readonly running = new Map<string, Holding>()
  private closed = false

  constructor(private readonly ports: Ports) {}

  holds(id: string): boolean {
    return this.running.has(id)
  }

  /** Case being executed by the worker of an attempt, or an empty string. */
  current(id: string): string {
    return this.running.get(id)?.caseId ?? ''
  }

  /** Interrupt the pause between steps and any advice in progress. */
  abort(id: string): void {
    this.running.get(id)?.abort.abort()
  }

  /** Give free slots to the attempts that can progress. */
  pump(): void {
    if (this.closed) return
    for (const attempt of allAttempts(this.ports.store)) {
      const waiting = attempt.status === 'queued' || attempt.status === 'recovering'
      if (!waiting || this.running.has(attempt.id)) continue
      if (this.running.size >= WORKERS) this.wait(attempt, this.reason(attempt))
      else if (needsBase(attempt.phase) && !reserve(this.ports.store, attempt))
        this.wait(attempt, 'base')
      else this.launch(attempt)
    }
  }

  private reason(attempt: Attempt) {
    const holder = holderOf(this.ports.store, resourceOf(attempt))
    const blocked = needsBase(attempt.phase) && holder !== undefined && holder !== attempt.id
    return blocked ? 'base' : 'slot'
  }

  private wait(attempt: Attempt, waitingFor: 'slot' | 'base'): void {
    if (attempt.status === 'queued' && attempt.waitingFor !== waitingFor)
      patchAttempt(this.ports.store, attempt.id, { waitingFor })
  }

  private launch(attempt: Attempt): void {
    const { id, session } = attempt
    const status = attempt.status === 'queued' ? 'running' : attempt.status
    patchAttempt(this.ports.store, id, { status, waitingFor: '' })
    const abort = new AbortController()
    const holding: Holding = { done: Promise.resolve(), abort, caseId: '' }
    this.running.set(id, holding)
    holding.done = work(this.ports, {
      id,
      session,
      signal: abort.signal,
      halted: () => this.closed,
      onCase: (caseId) => {
        holding.caseId = caseId
      },
    })
      .catch((error: unknown) => {
        process.emitWarning(`Mission worker stopped: ${String(error)}`)
      })
      .finally(() => {
        this.running.delete(id)
        this.pump()
      })
  }

  /** Resolve when no worker is running, after they fed the queue. */
  async idle(): Promise<void> {
    while (this.running.size > 0)
      await Promise.race([...this.running.values()].map((holding) => holding.done))
  }

  /** Stop every worker at a safe point. */
  async close(): Promise<void> {
    this.closed = true
    for (const holding of this.running.values()) holding.abort.abort()
    await Promise.all([...this.running.values()].map((holding) => holding.done))
  }
}
