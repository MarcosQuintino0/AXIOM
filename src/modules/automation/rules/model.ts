export interface RuleSource {
  title: string
  revision: string
  path?: string
  anchor?: string
}

export interface CaseReference {
  id: string
  spec: string
}

export interface Rule {
  code: string
  area?: string
  description: string
  source: RuleSource
  cases: CaseReference[]
  gap?: string
}

export interface Manifest {
  title: string
  document: string
  rules: Rule[]
}

export interface RuleFinding {
  severity: 'blocker' | 'review'
  code: string
  message: string
  rule?: string
  file?: string
}

/** `excluded` marks a located case that the runner is told to skip. */
export interface ResolvedCase extends CaseReference {
  state: 'found' | 'excluded' | 'unconfirmed'
}

/** `mapped` means that every cited case was located, never that the rule was executed. */
export type Mapping = 'mapped' | 'pending' | 'uncovered'

export interface ResolvedRule extends Rule {
  mapping: Mapping
  sourceFound: boolean
  cases: ResolvedCase[]
}
