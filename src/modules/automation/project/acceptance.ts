import { realpathSync, type Stats } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'

import { requireThat as check } from '../../../core/shared/assertions.js'
import { digest } from '../../../core/shared/hash.js'
import { conditionKey } from '../../scenario.js'
import { inputBytes, utf8 } from '../audit/files.js'
import { record } from '../audit/model.js'
import type { planAutomation } from '../decision/index.js'
import { expectedValue } from '../decision/input.js'
import { strictJson } from '../json.js'
import { safeEntry } from '../toolkit/files.js'
import { plainDirectory } from './workspace.js'

type Approval = Extract<ReturnType<typeof planAutomation>, { decision: 'automate' }>

type AcceptanceArtifact = 'original' | 'correction'
type AcceptanceIssue = {
  category:
    | 'invalid-request'
    | 'file-unreadable'
    | 'file-changed'
    | 'invalid-content'
    | 'scope-mismatch'
    | 'invalid-correction'
    | 'validation-failed'
  artifact?: AcceptanceArtifact
}

type AcceptanceDecision =
  | { decision: 'blocked'; reason: 'acceptance-required' }
  | { decision: 'blocked'; reason: 'invalid-acceptance'; acceptanceIssue?: AcceptanceIssue }
  | { decision: 'clarify'; reason: 'acceptance-disagrees' }
  | {
      decision: 'automate'
      reason: 'acceptance-matches'
      acceptanceHash: string
      correctionHash?: string
    }

const SCOPE_FIELDS = 'schema scenarioToken source revision'

interface AcceptanceEntry {
  artifact: AcceptanceArtifact
  path: string
  entry: Stats
}

class AcceptanceFailure extends Error {
  constructor(readonly issue: AcceptanceIssue) {
    super(issue.category)
  }
}

function acceptanceStage<T>(issue: AcceptanceIssue, run: () => T) {
  try {
    return run()
  } catch (error) {
    if (error instanceof AcceptanceFailure) throw error
    throw new AcceptanceFailure(issue)
  }
}

function requireCurrent(project: string, { artifact, path, entry }: AcceptanceEntry) {
  acceptanceStage({ category: 'file-changed', artifact }, () => {
    plainDirectory(project)
    const current = safeEntry(project, path)
    check(
      current?.nlink === 1 &&
        current.dev === entry.dev &&
        current.ino === entry.ino &&
        current.size === entry.size &&
        current.mtimeMs === entry.mtimeMs &&
        current.ctimeMs === entry.ctimeMs,
      'Acceptance file changed while reading',
    )
  })
}

function acceptanceFile(project: string, path: string, artifact: AcceptanceArtifact) {
  return acceptanceStage({ category: 'file-unreadable', artifact }, () => {
    plainDirectory(project)
    const entry = safeEntry(project, path)
    if (!entry) return undefined
    check(entry.isFile() && entry.nlink === 1, 'Expected a regular acceptance file')
    const file = join(project, path)
    const observed = { path, entry, artifact }
    try {
      check(!relative(file, realpathSync(file)), 'Acceptance file resolves through an alias')
      return { ...observed, bytes: inputBytes(project, path) }
    } finally {
      requireCurrent(project, observed)
    }
  })
}

function requireScope(
  input: Record<string, unknown>,
  scenarioToken: string,
  approval: Approval,
  artifact: AcceptanceArtifact,
) {
  check(input.schema === 1, 'Unsupported acceptance schema')
  if (
    input.scenarioToken !== scenarioToken ||
    input.source !== approval.source ||
    input.revision !== approval.revision
  )
    throw new AcceptanceFailure({ category: 'scope-mismatch', artifact })
}

function reviewValue(reviewer: unknown, expected: unknown, layer: Approval['layer']) {
  check(typeof reviewer === 'string' && reviewer.trim(), 'Expected an acceptance reviewer')
  return { reviewer, expected: expectedValue(expected, layer) }
}

function correctionReview(input: unknown, layer: Approval['layer']) {
  const { reviewer, expected, rationale } = record(input, 'reviewer expected rationale')
  check(typeof rationale === 'string' && rationale.trim(), 'Expected a review rationale')
  return reviewValue(reviewer, expected, layer)
}

function confirmsCorrection(
  bytes: Buffer,
  scope: { scenarioToken: string; acceptanceHash: string },
  original: ReturnType<typeof reviewValue>,
  approval: Approval,
) {
  if (approval.derivedExpectation !== true || original.expected === approval.expected)
    throw new AcceptanceFailure({ category: 'invalid-correction', artifact: 'correction' })
  const input = record(
    strictJson(utf8(bytes)),
    SCOPE_FIELDS + ' acceptanceHash independent correction',
  )
  requireScope(input, scope.scenarioToken, approval, 'correction')
  if (input.acceptanceHash !== scope.acceptanceHash)
    throw new AcceptanceFailure({ category: 'scope-mismatch', artifact: 'correction' })

  const independent = correctionReview(input.independent, approval.layer)
  const correction = correctionReview(input.correction, approval.layer)
  const reviewer = conditionKey(original.reviewer)
  if (
    conditionKey(independent.reviewer) === reviewer ||
    conditionKey(correction.reviewer) !== reviewer
  )
    throw new AcceptanceFailure({ category: 'invalid-correction', artifact: 'correction' })
  return independent.expected === approval.expected && correction.expected === approval.expected
}

function compareAcceptance(
  bytes: Buffer,
  correction: Buffer | undefined,
  scenarioToken: string,
  approval: Approval,
): AcceptanceDecision {
  const original = acceptanceStage({ category: 'invalid-content', artifact: 'original' }, () => {
    const input = record(strictJson(utf8(bytes)), SCOPE_FIELDS + ' reviewer expected')
    requireScope(input, scenarioToken, approval, 'original')
    return reviewValue(input.reviewer, input.expected, approval.layer)
  })
  const acceptanceHash = digest(bytes)
  const agrees = correction
    ? acceptanceStage({ category: 'invalid-content', artifact: 'correction' }, () =>
        confirmsCorrection(correction, { scenarioToken, acceptanceHash }, original, approval),
      )
    : original.expected === approval.expected
  if (!agrees) return { decision: 'clarify', reason: 'acceptance-disagrees' }
  return {
    decision: 'automate',
    reason: 'acceptance-matches',
    acceptanceHash,
    ...(correction && { correctionHash: digest(correction) }),
  }
}

/** Block generation without propagating raw receipt or filesystem errors. */
export function invalidAcceptance(issue: AcceptanceIssue, diagnostics = true) {
  return {
    decision: 'blocked',
    reason: 'invalid-acceptance',
    ...(diagnostics && { acceptanceIssue: issue }),
  } as const
}

/** Compare the receipts and optionally report a fixed category and artifact on invalid acceptance. */
export function checkAcceptance(
  project: string,
  scenarioToken: string,
  approval: Approval,
  { diagnostics = false }: { diagnostics?: boolean } = {},
): AcceptanceDecision {
  if (
    !isAbsolute(project) ||
    /^[\\/]{2}/.test(project) ||
    !/^scenario1-[0-9a-f]{64}$/.test(scenarioToken)
  )
    return invalidAcceptance({ category: 'invalid-request' }, diagnostics)
  try {
    const location = `docs/acceptance/${scenarioToken}`
    const original = acceptanceFile(project, `${location}.json`, 'original')
    const correction = acceptanceFile(project, `${location}.correction.json`, 'correction')
    if (!original) {
      if (correction)
        throw new AcceptanceFailure({ category: 'invalid-correction', artifact: 'correction' })
      return { decision: 'blocked', reason: 'acceptance-required' }
    }
    const result = compareAcceptance(original.bytes, correction?.bytes, scenarioToken, approval)
    if (correction) {
      requireCurrent(project, original)
      requireCurrent(project, correction)
    }
    return result
  } catch (error) {
    const issue: AcceptanceIssue =
      error instanceof AcceptanceFailure ? error.issue : { category: 'validation-failed' }
    return invalidAcceptance(issue, diagnostics)
  }
}
