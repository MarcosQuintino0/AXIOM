import { requireThat } from '../../src/core/shared/assertions.js'
import { parseRegression, protocol, type Run } from './regression-input.js'

/** Match cases by identity so changing the order cannot hide a loss. */
function pairResults(baseline: Run, candidate: Run) {
  requireThat(
    baseline.corpus === candidate.corpus && baseline.policy === candidate.policy,
    'Incomparable regression runs',
  )
  const message = 'Mismatched regression population'
  requireThat(baseline.results.size === candidate.results.size, message)
  return Array.from(baseline.results, ([id, before]) => {
    const after = candidate.results.get(id)
    requireThat(after !== undefined, message)
    return { before, after }
  })
}

/**
 * Compare two runs over the same frozen cases. Any lost case is a regression, even when gains keep
 * or raise the total. Equal revisions are allowed as a self-control. Only aggregates are returned,
 * and the absence of losses does not prove improvement or approve the candidate.
 *
 * @throws When the input is malformed or the runs are not comparable. Messages never quote it.
 */
export function compareRegression(input: unknown) {
  const { baseline, candidate } = parseRegression(input)
  const pairs = pairResults(baseline, candidate)
  const losses = pairs.filter(({ before, after }) => before && !after).length
  return {
    protocol,
    total: pairs.length,
    before: pairs.filter(({ before }) => before).length,
    after: pairs.filter(({ after }) => after).length,
    gains: pairs.filter(({ before, after }) => !before && after).length,
    losses,
    regressed: losses > 0,
  }
}
