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
  /** Open question about the rule. Only `schema: 2` declares it. */
  pending?: string
  /** Structured expectations. Only `schema: 2` declares them. */
  expected?: Expectation[]
}

export interface Expectation {
  key: string
  value: string | number | boolean | null
}

export interface Domain {
  key: string
  title: string
}

export interface Manifest {
  title: string
  document: string
  rules: Rule[]
}

/** A `schema: 2` rule: the historical code plus a domain and a readable name. */
export interface CatalogRule extends Rule {
  domain: string
  name: string
  title?: string
  alias?: string
}

export interface CatalogManifest extends Manifest {
  coverage: string
  references?: string
  domains: Domain[]
  rules: CatalogRule[]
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

export type ResolvedCatalogRule = Omit<CatalogRule, 'cases'> & ResolvedRule

export interface ResolvedRule extends Rule {
  mapping: Mapping
  sourceFound: boolean
  cases: ResolvedCase[]
}
