/**
 * What AXIOM allows its agents to do, by the role of a repository. These are rules of AXIOM, not
 * technical locks: the lock that Git applies in a clone is read separately, in `guard.ts`.
 */
import type { Role } from './products.js'

type Environment = 'original' | 'performance-copy' | 'qa-area'
type EditRule = 'forbidden' | 'until-isolated' | 'performance-only' | 'automation-only'

export interface AgentRule {
  environment: Environment
  edit: EditRule
  commit: 'forbidden'
  push: 'forbidden'
}

/** Everything that has to be proven before an agent may edit the temporary copy. */
export const isolationConditions = ['original', 'copy', 'actions', 'network'] as const
export type IsolationCondition = (typeof isolationConditions)[number]

/** The panel has no verifier and receives no proof, so it holds nothing as proven. */
export const provenByPanel: ReadonlySet<IsolationCondition> = new Set()

/** Denied while any condition is not proven. */
export const copyEditingAllowed = (proven: ReadonlySet<IsolationCondition>) =>
  isolationConditions.every((condition) => proven.has(condition))

const rule = (environment: Environment, edit: EditRule): AgentRule => ({
  environment,
  edit,
  commit: 'forbidden',
  push: 'forbidden',
})

/** The original first, then the one place where an agent of this role may write. */
export function agentRules(role: Role, proven: ReadonlySet<IsolationCondition>): AgentRule[] {
  const original = rule('original', 'forbidden')
  if (role === 'tests') return [original, rule('qa-area', 'automation-only')]
  const edit = copyEditingAllowed(proven) ? 'performance-only' : 'until-isolated'
  return [original, rule('performance-copy', edit)]
}
