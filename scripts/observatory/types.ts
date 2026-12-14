export interface SkillProfile {
  name: string
  category: string
  purpose: string
  tools: string[]
  limits: string[]
  missingInput: string
  metric: string
}

export interface SkillCase {
  id: string
  kind: 'activation' | 'handoff' | 'behavior'
  request: string
  expectedSkill: string
  expectation: string
  input?: unknown
  output?: unknown
}

export interface Measurement {
  /** Optional, documented chronological order across dates; absence preserves alternative comparisons. */
  round?: number
  /** Exact sample, stage, protocol and target identities for generated laboratory measurements. */
  cohort?: string
  skill: string
  date: string
  version: string
  metric: string
  kind: 'contract' | 'behavior' | 'outcome'
  protocol: string
  model: string
  passed: number
  total: number
  source: string
  note: string
}

export interface Series {
  variant?: string
  metric: string
  kind: Measurement['kind']
  protocol: string
  model: string
  points: Measurement[]
  delta: number | null
}

export interface SkillDetail extends SkillProfile {
  cases: SkillCase[]
  series: Series[]
  checks: { name: string; passed: boolean; detail: string }[]
}

export interface EngineeringSnapshot {
  date: string
  version: string
  source: string
  tests: number
  unsafe: number
  complexity: number
  depth: number
  longFunctions: number
  longFiles: number
}

export interface Observatory {
  generatedAt: string
  revision: string
  skills: SkillDetail[]
  engineering: EngineeringSnapshot[]
}
