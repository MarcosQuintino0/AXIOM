export interface OrbitGoalSource {
  label: string
  path: string
}

export interface OrbitGoalTarget {
  direction: 'at-least' | 'at-most'
  percent: number
  authority: 'proposed' | 'frozen'
  minimumSample: number | null
  fraction?: { numerator: number; denominator: number }
}

export interface OrbitGoalObservation {
  numerator: number
  denominator: number
  plannedDenominator: number | null
  percent: number
  date: string
  label: string
  scope: string
  unit: string
  source: OrbitGoalSource
}

export type OrbitGoalStatus = 'met' | 'missed' | 'insufficient' | 'unmeasured' | 'blocked'

interface OrbitGoalComparison {
  previous: OrbitGoalObservation
  deltaPoints: number
  note: string
}

export interface OrbitGoal {
  id: string
  label: string
  description: string
  formula: string
  target: OrbitGoalTarget
  observation: OrbitGoalObservation | null
  targetUnavailable?: boolean
  status: OrbitGoalStatus
  thresholdResult: 'met' | 'missed' | null
  sources: OrbitGoalSource[]
  comparison: OrbitGoalComparison | null
  blockers: string[]
}

export interface OrbitGoalArea {
  id: string
  label: string
  description: string
  availabilityNote?: string
  sources?: OrbitGoalSource[]
  goals: OrbitGoal[]
}

export interface GoalCount extends Omit<OrbitGoalObservation, 'percent' | 'plannedDenominator'> {
  plannedDenominator?: number
}

export interface GoalEvidence {
  current: GoalCount
  qualification: 'scoped' | 'complete' | 'blocked'
  pair?: { previous: GoalCount; note: string }
}

export interface GoalDefinition extends Pick<
  OrbitGoal,
  'id' | 'label' | 'description' | 'formula' | 'target' | 'sources' | 'blockers'
> {
  evidence?: GoalEvidence
}

export interface GoalAreaDefinition extends Omit<OrbitGoalArea, 'goals'> {
  goals: GoalDefinition[]
}
