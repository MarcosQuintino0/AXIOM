import type { RunContext } from '../../core/types.js'

/**
 * Link the owner to the actual run in the same write that reserves it.
 * The locked session appends a run and flushes before invoking the runner.
 * A plan rejected before that point must never claim the next execution ID.
 */
export function linkReservation(ctx: RunContext, onReserved: (id: string) => void): RunContext {
  const index = ctx.state.runs.length
  let linked = false
  return {
    ...ctx,
    flush() {
      const reservation = ctx.state.runs[index]
      if (!linked && reservation) {
        onReserved(reservation.id)
        linked = true
      }
      ctx.flush()
    },
  }
}
