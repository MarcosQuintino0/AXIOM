import { isRecord, requireThat } from '../../src/core/shared/assertions.js'
import { digest as hash } from '../../src/core/shared/hash.js'

interface Signature {
  key: string
  upgrade: string | undefined
}

export interface TestShape {
  cases: number
  bodies: string[]
  assertions: Signature[]
}
type Shapes = ReadonlyMap<string, TestShape>

interface Loss {
  id: string
  test: string
  removedCases: number
  removedAssertions: string[]
}

function fingerprint(shape: TestShape) {
  return hash(
    JSON.stringify([shape.cases, shape.assertions.map(({ key }) => key).sort(), shape.bodies]),
  )
}

function missing(before: Signature[], after: Signature[]) {
  const counts = new Map<string, number>()
  for (const { key } of after) counts.set(key, (counts.get(key) ?? 0) + 1)
  function consume(key: string) {
    const remaining = counts.get(key) ?? 0
    if (remaining) counts.set(key, remaining - 1)
    return remaining > 0
  }
  // Reserve exact matches first so a single awaited assertion cannot cover two former calls.
  return before
    .filter(({ key }) => !consume(key))
    .filter(({ upgrade }) => !upgrade || !consume(upgrade))
    .map(({ key }) => key)
}

function relocationOptions(before: Shapes, after: Shapes) {
  const options = new Map<string, string[]>()
  for (const [name, shape] of after) {
    if (before.has(name)) continue
    const key = fingerprint(shape)
    const matches = options.get(key) ?? []
    matches.push(name)
    options.set(key, matches)
  }
  return options
}

/** Match each renamed executable test once. An existing sibling cannot absorb a loss. */
export function compareTests(before: Shapes, after: Shapes) {
  const moved: { from: string; to: string }[] = []
  const losses: Loss[] = []
  const options = relocationOptions(before, after)
  for (const [test, original] of before) {
    const current = after.get(test)
    const destination = !current && options.get(fingerprint(original))?.pop()
    if (destination) {
      moved.push({ from: test, to: destination })
      continue
    }
    const removedCases = Math.max(0, original.cases - (current?.cases ?? 0))
    const removedAssertions = missing(original.assertions, current?.assertions ?? [])
    if (removedCases || removedAssertions.length) {
      const id = hash(
        JSON.stringify([test, fingerprint(original), current && fingerprint(current)]),
      )
      losses.push({ id, test, removedCases, removedAssertions })
    }
  }
  return { moved, losses }
}

interface Review {
  id: string
  reason: string
  reference: string
  replacement: string
  replacementHash: string
}

/** Bind a review to a concrete versioned replacement with executable assertions. */
function validateReview(input: unknown, replacements: ReadonlyMap<string, string>): Review {
  requireThat(isRecord(input), 'Expected an integrity review object')
  const { id, reason, reference, replacement, replacementHash } = input
  requireThat(typeof id === 'string' && /^[a-f0-9]{64}$/.test(id), 'Invalid integrity loss ID')
  requireThat(
    typeof reason === 'string' && reason.trim().length >= 20,
    'Explain the replacement coverage',
  )
  requireThat(
    typeof reference === 'string' && /^(?:#[1-9]\d*|https:\/\/\S+)$/.test(reference),
    'Link the review to an issue or pull request',
  )
  requireThat(
    typeof replacement === 'string' &&
      typeof replacementHash === 'string' &&
      replacements.get(replacement) === replacementHash,
    'Missing or changed replacement test',
  )
  return { id, reason, reference, replacement, replacementHash }
}

/** Bind replacement evidence to the entire file including fixtures, independent of checkout line endings. */
export function replacementHash(text: string) {
  return hash(text.replace(/\r\n?/g, '\n'))
}

/** Escalate unmatched losses to blockers and retain a visible audit trail for every exception. */
export function enforceIntegrity(
  report: {
    errors: string[]
    warnings: string[]
    losses: Loss[]
    replacements: Record<string, string>
  },
  input: unknown,
) {
  requireThat(Array.isArray(input), 'Expected an array of integrity reviews')
  const replacements = new Map(Object.entries(report.replacements))
  const pending = new Map(report.losses.map((loss) => [loss.id, loss]))
  const reviewed: Review[] = []
  for (const row of input) {
    const review = validateReview(row, replacements)
    requireThat(pending.delete(review.id), 'Unknown, duplicate or outdated integrity review')
    reviewed.push(review)
    report.warnings.push('Reviewed test replacement ' + review.id + ' ' + review.reference)
  }
  for (const loss of pending.values()) {
    report.errors.push(
      loss.test +
        ' lost ' +
        loss.removedCases +
        ' test declarations and ' +
        loss.removedAssertions.length +
        ' original assertions. Restore coverage or document replacement ' +
        loss.id,
    )
  }
  return reviewed
}
