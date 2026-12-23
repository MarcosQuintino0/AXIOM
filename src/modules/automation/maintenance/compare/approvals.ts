import type { MaintenanceContext, MaintenanceFinding, ProofApproval } from '../model.js'
import type { ProofChange } from '../reports.js'

const KINDS: Partial<Record<ProofChange['state'], ProofApproval['kind']>> = {
  lost: 'removed',
  weakened: 'weakened',
  changed: 'changed',
}

const REFUSALS = {
  'approval-by-author': 'A aprovação foi registrada por um autor dos requisitos',
  'approval-of-other-revision': 'A aprovação não corresponde à revisão da regra',
  'unused-approval': 'A aprovação não corresponde a nenhuma mudança de prova',
} as const

function person(name: string) {
  return name.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase()
}

function refusal(code: keyof typeof REFUSALS, requirement: string): MaintenanceFinding {
  return { severity: 'review', code, message: REFUSALS[code], requirement }
}

/** Why a decision cannot release this requirement; undefined when it can. */
export function refusedBy(
  context: MaintenanceContext,
  approval: ProofApproval,
  change: Pick<ProofChange, 'rule' | 'requirement'>,
) {
  const baseline = context.baseline?.requirements
  const authors = [context.requirements.author, baseline?.author ?? ''].map(person)
  if (authors.includes(person(approval.reviewer))) return 'approval-by-author'
  const rule = context.catalog.rules.find(({ code }) => code === change.rule)
  const previous = baseline?.requirements.find(({ id }) => id === change.requirement)
  const supported = rule
    ? approval.revision === rule.source.revision
    : approval.revision !== previous?.revision
  return supported ? undefined : 'approval-of-other-revision'
}

/** Apply the reviewer's decisions. A refused or idle decision changes nothing and is reported. */
export function applyApprovals(context: MaintenanceContext, changes: ProofChange[]) {
  const used = new Set<ProofApproval>()
  const findings: MaintenanceFinding[] = []
  const decided = changes.map((change): ProofChange => {
    const kind = KINDS[change.state]
    const approval = context.approvals.find(
      (item) => item.requirement === change.requirement && item.kind === kind,
    )
    if (!approval) return change
    used.add(approval)
    const code = refusedBy(context, approval, change)
    if (code) {
      findings.push(refusal(code, change.requirement))
      return change
    }
    const { reviewer, reason } = approval
    return { ...change, state: 'approved', approval: { reviewer, reason } }
  })
  const idle = context.approvals.filter((item) => !used.has(item))
  findings.push(...idle.map((item) => refusal('unused-approval', item.requirement)))
  return { changes: decided, findings }
}
