import type { Gate, Result } from './policy.js'

/** Integrity notes can accompany a reviewed change. Maintenance must have no diagnostics. */
export function passedGate(result: Result): boolean {
  return (
    result.status === 'passed' &&
    result.exitCode === 0 &&
    (result.command !== 'inspect:maintainability' || result.warnings.length === 0)
  )
}

/** Evaluate the expected command list, never the severity asserted by an external result. */
export function approved(expected: Gate[], results: Result[]): boolean {
  if (!expected.some((rule) => rule.level === 'blocker') || results.length !== expected.length)
    return false
  if (new Set(expected.map((rule) => rule.command)).size !== expected.length) return false
  return expected.every((rule) => {
    const result = results.find((entry) => entry.command === rule.command)
    if (!result) return false
    return (
      passedGate(result) ||
      (result.status === 'failed' &&
        rule.level === 'warning' &&
        result.exitCode === 1 &&
        result.warnings.length > 0)
    )
  })
}
