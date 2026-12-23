import { expectationKey } from '../expectation.js'
import type {
  MaintenanceContext,
  MaintenanceFinding,
  ProofApproval,
  Requirement,
} from '../model.js'
import type { ProofChange } from '../reports.js'
import type { Compared } from './changes.js'

const KINDS: Partial<Record<ProofChange['state'], ProofApproval['kind']>> = {
  lost: 'removed',
  weakened: 'weakened',
  changed: 'changed',
}

const REFUSALS = {
  'approval-by-author': 'A aprovação foi registrada por um autor dos requisitos',
  'approval-of-other-revision': 'A aprovação não corresponde à revisão da regra',
  'approval-without-expectation':
    'A aprovação de uma prova crítica precisa declarar o novo resultado esperado',
  'approval-of-other-expectation':
    'O resultado esperado declarado na aprovação difere do exigido pelo requisito atual',
  'approval-without-updated-requirement':
    'A execução compara outro resultado esperado: atualize o requisito antes de aprovar',
  'unused-approval': 'A aprovação não corresponde a nenhuma mudança de prova',
} as const

type Decided = Pick<ProofChange, 'rule' | 'requirement'> & { reason?: string }

function person(name: string) {
  return name.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase()
}

function refusal(code: keyof typeof REFUSALS, requirement: string): MaintenanceFinding {
  return { severity: 'review', code, message: REFUSALS[code], requirement }
}

/** A critical proof that now compares something else needs the reviewer's own expected value. */
function expectationRefusal(
  previous: Requirement,
  approval: ProofApproval,
  carrier: Requirement | undefined,
) {
  if (!carrier) return undefined
  const otherEntity = carrier.entity !== undefined && carrier.entity !== previous.entity
  if (!otherEntity && expectationKey(carrier) === expectationKey(previous)) return undefined
  if (!approval.expectation) return 'approval-without-expectation'
  return expectationKey(approval.expectation) === expectationKey(carrier)
    ? undefined
    : 'approval-of-other-expectation'
}

/**
 * Why a decision cannot release this requirement; undefined when it can. `carrier` is the current
 * requirement that now holds the proof with another expected value or entity.
 */
export function refusedBy(
  context: MaintenanceContext,
  approval: ProofApproval,
  change: Decided,
  carrier?: Requirement,
) {
  const baseline = context.baseline?.requirements
  const authors = [context.requirements.author, baseline?.author ?? ''].map(person)
  if (authors.includes(person(approval.reviewer))) return 'approval-by-author'
  const rule = context.catalog.rules.find(({ code }) => code === change.rule)
  const previous = baseline?.requirements.find(({ id }) => id === change.requirement)
  const supported = rule
    ? approval.revision === rule.source.revision
    : approval.revision !== previous?.revision
  if (!supported) return 'approval-of-other-revision'
  if (!previous?.critical) return undefined
  if (change.reason === 'expectation-differs') return 'approval-without-updated-requirement'
  return expectationRefusal(previous, approval, carrier)
}

/** Apply the reviewer's decisions. A refused or idle decision changes nothing and is reported. */
export function applyApprovals(context: MaintenanceContext, compared: Compared[]) {
  const used = new Set<ProofApproval>()
  const findings: MaintenanceFinding[] = []
  const changes = compared.map(({ change, carrier }): ProofChange => {
    const kind = KINDS[change.state]
    const approval = context.approvals.find(
      (item) => item.requirement === change.requirement && item.kind === kind,
    )
    if (!approval) return change
    used.add(approval)
    const code = refusedBy(context, approval, change, carrier)
    if (code) {
      findings.push(refusal(code, change.requirement))
      return change
    }
    const { reviewer, reason } = approval
    return { ...change, state: 'approved', approval: { reviewer, reason } }
  })
  const idle = context.approvals.filter((item) => !used.has(item))
  findings.push(...idle.map((item) => refusal('unused-approval', item.requirement)))
  return { changes, findings }
}
