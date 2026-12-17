import { canonicalDigest } from '../../scenario.js'
import type { planAutomation } from '../decision/index.js'
import { reconcile } from '../diagnostics/attempts.js'
import {
  confirmsEntity,
  confirmsInitialState,
  type Evidence,
  observationsFor,
} from '../diagnostics/evidence.js'
import type { Observation, Scope, Subject } from '../diagnostics/types.js'
import { isDiagnosticBatch } from '../diagnostics/validation.js'
import { type ApiScript, fieldPath, type Profile, testId, type WebScript } from './input.js'
import { matchesReadback } from './readback.js'

type Approval = Extract<ReturnType<typeof planAutomation>, { decision: 'automate' }>
type Script = ApiScript | WebScript
type MatchedTrace = ReturnType<typeof reconcile>['matched'][number]

interface ControlDecision {
  decision: 'blocked' | 'investigate' | 'automate'
  reason: string
}

/** Bind a capture to the case, execution inputs and rule reference before revealing the expected value. */
export function scenarioIdentity(
  approval: Approval,
  script: Script,
  profile: Profile,
  projectName: string,
): string {
  const { id, product, layer, subject, criterion, revision, source, resolutionToken } = approval
  const steps = script.layer === 'backend' ? [script.setup, script.request] : script.actions
  return (
    'scenario1-' +
    canonicalDigest({
      id,
      product,
      layer,
      subject,
      criterion,
      revision,
      source,
      resolutionToken,
      requiresReview: approval.requiresReview,
      readback: approval.readback,
      entity: approval.entity,
      rulingToken: approval.rulingToken,
      profile,
      projectName,
      steps,
    })
  )
}

/** Use the same target in the preflight request and the control verifier. */
export function controlSubject(approval: Approval): Subject {
  if (approval.layer === 'frontend')
    return { stage: 'ui', target: testId(approval.subject), field: 'text' }
  const field = fieldPath(approval.subject).join('.')
  return approval.readback
    ? { stage: 'persistence', target: approval.readback.resource, field }
    : { stage: 'api', target: 'response', field }
}

/** Identify the observation taken immediately before a final browser click. */
export function beforeClickSubject(script: Script, subject: Subject): Subject | undefined {
  if (script.layer === 'frontend' && script.actions.at(-1)?.action === 'click')
    return { stage: 'ui', target: subject.target, field: 'textBeforeClick' }
  return undefined
}

interface ControlProject {
  profile: Profile
  projectName: string
  controlToken: string
  controlDelivery?: Pick<Scope, 'organization' | 'environment'> | undefined
}

function matchesScenario(
  scope: Scope,
  approval: Approval,
  script: Script,
  { profile, projectName }: ControlProject,
) {
  return (
    approval.layer === script.layer &&
    matchesReadback(approval, script) &&
    (profile === 'api') === (script.layer === 'backend') &&
    scope.profile === profile &&
    scope.project === projectName &&
    scope.product === approval.product &&
    scope.testRevision === scenarioIdentity(approval, script, profile, projectName)
  )
}

function blocked(reason: string): ControlDecision {
  return { decision: 'blocked', reason }
}

function confirmsClickEffect(evidence: Evidence, subject: Subject, after: Observation) {
  const [before, duplicate] = observationsFor(evidence, subject)
  return (
    before !== undefined &&
    duplicate === undefined &&
    before.sequence < after.sequence &&
    (before.value === null || typeof before.value === 'string') &&
    typeof after.value === 'string' &&
    before.value !== after.value
  )
}

function failedOnEffect(evidence: Evidence, actual: Observation, expected: Approval['expected']) {
  const failed = evidence.comparisons.at(-1)
  return (
    failed?.actual.sequence === actual.sequence &&
    failed.comparison.expected.kind === 'literal' &&
    failed.comparison.expected.value === expected
  )
}

function classifyAttempt(
  { trace, evidence }: MatchedTrace,
  subject: Subject,
  approval: Approval,
  beforeClick: Subject | undefined,
): ControlDecision {
  const { expected, readback } = approval
  const [actual, duplicate] = observationsFor(evidence, subject)
  if (!actual || duplicate)
    return blocked(beforeClick ? 'control-click-effect-unconfirmed' : 'control-effect-unconfirmed')
  if (beforeClick && !confirmsClickEffect(evidence, beforeClick, actual))
    return blocked('control-click-effect-unconfirmed')
  if (readback && !confirmsInitialState(evidence, subject, readback.initial))
    return blocked('control-initial-state-unconfirmed')
  if (!confirmsEntity(evidence, subject, approval.entity))
    return blocked('control-entity-unconfirmed')
  if (trace.terminal.kind === 'failed' && !failedOnEffect(evidence, actual, expected))
    return blocked('control-failed-outside-effect')
  return actual.value === expected
    ? { decision: 'automate', reason: 'control-matches-rule' }
    : { decision: 'investigate', reason: 'control-contradicts-rule' }
}

function matchesDeployment(scope: Scope, fixed: ControlProject['controlDelivery']) {
  return (
    !fixed || (scope.organization === fixed.organization && scope.environment === fixed.environment)
  )
}

/** Require independent, complete control evidence before the approved case can be generated. */
export function checkControl(
  approval: Approval,
  script: Script,
  project: ControlProject,
  input: unknown,
): ControlDecision {
  const { controlToken } = project
  if (!/^qa1-[0-9a-f]{64}$/.test(controlToken)) return blocked('invalid-control-token')
  if (!isDiagnosticBatch(input)) return blocked('invalid-control-batch')

  const { scope, delivery, expected } = input
  if (!matchesDeployment(scope, project.controlDelivery)) return blocked('control-scope-mismatch')
  if (delivery !== controlToken || !matchesScenario(scope, approval, script, project))
    return blocked('control-scenario-mismatch')
  if (expected.some((attempt) => attempt.caseId !== approval.id || attempt.retry !== 0))
    return blocked('invalid-control-attempt')

  const { report, matched } = reconcile(input)
  if (report.verdict !== 'complete' || report.pendingTraceIndexes.length > 0)
    return blocked('control-attempts-unreconciled')

  const subject = controlSubject(approval)
  const beforeClick = beforeClickSubject(script, subject)
  const results = matched.map((entry) => classifyAttempt(entry, subject, approval, beforeClick))
  return (
    results.find(({ decision }) => decision === 'blocked') ??
    results.find(({ decision }) => decision === 'investigate') ?? {
      decision: 'automate',
      reason: 'control-matches-rule',
    }
  )
}
