import { safeFailure } from './link-failure.js'
import { stopIfCancelled } from './link-transport.js'

type Work = (cancelled: AbortSignal) => Promise<void>

/** Runs one operation at a time and lets a final one interrupt everything before it. */
export class LinkQueue {
  #cancel = new AbortController()
  #tail: Promise<void> = Promise.resolve()
  #last: { key: string; result: Promise<void> } | undefined

  /** Aborted by the next interruption. For work that runs beside the queue. */
  get cancelled(): AbortSignal {
    return this.#cancel.signal
  }

  /** Joins the newest operation when it has the same key, so that the order is never changed. */
  add(key: string, work: Work): Promise<void> {
    return this.#join(key) ?? this.#append(key, work, this.#cancel.signal)
  }

  /** Cancels what is running or waiting. The new operation itself cannot be cancelled. */
  interrupt(key: string, work: Work): Promise<void> {
    const same = this.#join(key)
    if (same) return same
    this.#cancel.abort()
    this.#cancel = new AbortController()
    return this.#append(key, work, new AbortController().signal)
  }

  #join(key: string) {
    return this.#last?.key === key ? this.#last.result : undefined
  }

  #append(key: string, work: Work, cancelled: AbortSignal) {
    const result = this.#tail.then(async () => {
      try {
        stopIfCancelled(cancelled)
        await work(cancelled)
      } catch (error) {
        throw safeFailure(error)
      }
    })
    const entry = { key, result }
    const settle = () => {
      if (this.#last === entry) this.#last = undefined
    }
    this.#last = entry
    this.#tail = result.then(settle, settle)
    return result
  }
}
