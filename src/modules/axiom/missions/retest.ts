import type { AttemptSummary, Installation } from './model.js'
import { isLive } from './store-attempts.js'

/** An interrupted run must not prevent a new retest of the current installation. */
export function reusableRetest(
  entry: Pick<
    AttemptSummary,
    'origin' | 'generation' | 'version' | 'status' | 'reason' | 'outcome'
  >,
  origin: string,
  installation: Installation,
) {
  return (
    entry.origin === origin &&
    entry.generation === installation.generation &&
    entry.version === installation.version &&
    (isLive(entry.status) ||
      (entry.status === 'ended' &&
        entry.reason === '' &&
        (entry.outcome === 'passed' || entry.outcome === 'failed')))
  )
}
