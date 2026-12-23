import type { MaintenanceContext, MaintenanceFinding } from '../model.js'
import type { EfficacyReport, TransitionView, TrialView } from '../reports.js'
import { compareText } from '../view.js'
import { assessTransition } from './transitions.js'
import { assessTrial } from './trials.js'

type RuleRow = EfficacyReport['rules'][number]

const CONTRADICTS: TrialView['state'][] = ['not-detected', 'false-positive']

/** One trial that demonstrates is not enough when another one of the requirement contradicts it. */
function assessRequirementTrials(id: string, trials: TrialView[]) {
  const own = trials.filter(({ requirement }) => requirement === id)
  const contradicted = own.some(({ state }) => CONTRADICTS.includes(state))
  const demonstrated = !contradicted && own.some(({ state }) => state === 'demonstrated')
  const open = own.filter(({ state }) => state !== 'demonstrated')
  const reasons = own.length ? open.map(({ reason }) => reason) : ['no-trial']
  return {
    demonstrated,
    contradicted,
    pending: demonstrated ? [] : reasons.map((reason) => id + ': ' + reason),
  }
}

function transitionGaps(context: MaintenanceContext, views: TransitionView[], code: string) {
  const revision = context.catalog.rules.find((rule) => rule.code === code)?.source.revision
  return context.requirements.transitions.flatMap((item) => {
    if (item.rule !== code) return []
    const state = views.find(({ id }) => id === item.id)?.state
    const gap = item.revision === revision ? state : 'stale-requirement'
    return gap === 'observed' ? [] : ['transition ' + item.id + ': ' + gap]
  })
}

function ruleState(total: number, demonstrated: number, gaps: number, contradicted: boolean) {
  if (total && demonstrated === total && !gaps) return 'demonstrated'
  if (demonstrated) return 'partial'
  return contradicted ? 'not-demonstrated' : 'pending'
}

function assessRule(
  context: MaintenanceContext,
  code: string,
  trials: TrialView[],
  transitions: TransitionView[],
): RuleRow {
  const results = context.requirements.requirements
    .filter(({ rule, mandatory }) => rule === code && mandatory)
    .map(({ id }) => assessRequirementTrials(id, trials))
  const demonstrated = results.filter((item) => item.demonstrated).length
  const gaps = transitionGaps(context, transitions, code)
  const pending = [
    ...results.flatMap((item) => item.pending),
    ...gaps,
    ...(results.length ? [] : ['no-requirement']),
  ]
  const contradicted = results.some((item) => item.contradicted)
  return {
    code,
    state: ruleState(results.length, demonstrated, gaps.length, contradicted),
    demonstrated,
    requirements: results.length,
    pending: [...new Set(pending)].sort(compareText),
  }
}

function unknownRequirements(trials: TrialView[]): MaintenanceFinding[] {
  const unknown = trials.filter(({ reason }) => reason === 'unknown-requirement')
  return [...new Set(unknown.map(({ requirement }) => requirement))].map((requirement) => ({
    severity: 'review',
    code: 'unknown-requirement',
    message: 'A prova de eficácia cita um requisito que não existe',
    requirement,
  }))
}

/**
 * Say, per rule, whether its proofs are known to detect the supplied defects without failing a
 * second correct implementation. Claims nothing beyond the supplied evidence and never exposes
 * observed or expected values.
 */
export function assessEfficacy(context: MaintenanceContext): EfficacyReport {
  const trials = context.request.trials.map((trial) => assessTrial(context, trial))
  const transitions = context.requirements.transitions.map((item) =>
    assessTransition(context, item),
  )
  const rules = context.catalog.rules
    .map(({ code }) => code)
    .sort(compareText)
    .map((code) => assessRule(context, code, trials, transitions))
  const findings = [...context.findings, ...unknownRequirements(trials)]
  const complete = !findings.length && rules.every(({ state }) => state === 'demonstrated')
  return {
    schema: 1,
    kind: 'automation-efficacy',
    status: complete ? 'complete' : 'review',
    rules,
    trials,
    transitions,
    findings,
  }
}
