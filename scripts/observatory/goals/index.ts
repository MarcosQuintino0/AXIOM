import { assessGoal } from './assessment.js'
import { automation } from './automation.js'
import { investigation } from './investigation.js'
import { knowledge } from './knowledge.js'
import { harness, orchestration, security } from './operations.js'
import { hasReviewedGoalSource } from './sources.js'
import type { OrbitGoalArea, OrbitGoalSource } from './types.js'

export { retrievalStudy } from './knowledge.js'
export { hasReviewedGoalSource, unavailableStudies } from './sources.js'
export type {
  OrbitGoal,
  OrbitGoalArea,
  OrbitGoalComparison,
  OrbitGoalObservation,
  OrbitGoalSource,
  OrbitGoalStatus,
  OrbitGoalTarget,
} from './types.js'

/** Project documented public summaries. Missing or modified reports leave rates without evidence. */
export function buildOrbitGoals(root: string): OrbitGoalArea[] {
  const reviewed = new Map<string, boolean>()
  const hasSource = ({ path }: OrbitGoalSource) => {
    const cached = reviewed.get(path)
    if (cached !== undefined) return cached
    const valid = hasReviewedGoalSource(root, path)
    reviewed.set(path, valid)
    return valid
  }
  return [investigation, knowledge, automation, security, orchestration, harness].map(
    ({ goals, sources, availabilityNote, ...area }) => {
      const available = sources?.filter(hasSource)
      const note =
        available?.length === sources?.length
          ? availabilityNote
          : 'Evidência de área indisponível. Há fontes ausentes ou alteradas neste checkout.'
      return {
        ...area,
        ...(note ? { availabilityNote: note } : {}),
        ...(available ? { sources: available } : {}),
        goals: goals.map((goal) => assessGoal(goal, hasSource)),
      }
    },
  )
}
