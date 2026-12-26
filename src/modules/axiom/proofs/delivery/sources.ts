/* The source analysis of the mission, reduced to names and reasons. No line of code goes out. */
import { readDossier } from '../impact.js'
import { protect } from '../protect.js'
import { vaultOf } from './material.js'
import type { DeliveryDesk, SourceSummary } from './model.js'

const reaches = { direct: 'ligação direta', indirect: 'ligação indireta' } as const

/** Summary of the analysis, or undefined when no source was authorized for this mission. */
export function sourcesOf(desk: DeliveryDesk, attempt: string): SourceSummary | undefined {
  const reading = readDossier(vaultOf(desk), attempt)
  if (!reading) return undefined
  if (reading.state === 'damaged')
    return {
      notice: 'A análise das fontes foi alterada depois do registro e não foi usada.',
      repositories: [],
      reached: [],
      gaps: [],
    }
  const { origin, repositories, reaches: found, gaps, limits } = reading.dossier
  return {
    notice: protect(origin.notice),
    repositories: repositories.map(({ name, base, head }) => protect(`${name}: ${base} a ${head}`)),
    reached: found.map(({ change, target, reach }) =>
      protect(`${change} alcança ${target} (${reaches[reach]})`),
    ),
    gaps: [...new Set([...gaps.map((gap) => gap.text), ...limits])].map(protect),
  }
}
