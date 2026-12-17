import type { Attempt, Scope, Subject } from './types.js'

/** Identify one attempt within an already scoped test execution. */
export function attemptKey({ run, caseId, repeat, retry }: Attempt) {
  return JSON.stringify([run, caseId, repeat, retry])
}

/** Match the same logical test instance between two separately executed versions. */
export function challengeKey({ caseId, repeat, retry }: Attempt) {
  return JSON.stringify([caseId, repeat, retry])
}

/** Include all workspace dimensions that distinguish equal-looking tests. */
export function scopeKey(scope: Scope) {
  return JSON.stringify([
    scope.organization,
    scope.product,
    scope.environment,
    scope.project,
    scope.profile,
    scope.testRevision,
  ])
}

/** Separate logging locations and fields even when observed text happens to match. */
export function subjectKey({ stage, target, field }: Subject) {
  return JSON.stringify([stage, target, field])
}
