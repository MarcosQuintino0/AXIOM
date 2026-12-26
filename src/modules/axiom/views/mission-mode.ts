/** Who works in one investigation and what it may cost, in the words of the person. */
import type { AttemptSummary } from '../missions/model.js'
import { usesRealClient } from '../missions/team.js'
import { clientNames, isReal } from './mission-shared.js'

/** Show the limit accepted by the operator, in US dollars. */
export const dollars = (value: number) => `US$ ${value.toFixed(2).replace('.', ',')}`

/** A simulation is only called free of AI when no agent of its team is a real client. */
export function modeName(attempt: AttemptSummary) {
  if (isReal(attempt)) return 'Claude'
  const { team } = attempt
  if (!usesRealClient(team)) return 'Simulação sem IA'
  const clients = team.roles.map((role) => role.client).filter((client) => client !== 'simulated')
  const names = [...new Set(clients)].map((client) => clientNames[client])
  return `Simulação com sugestões de ${names.join(' e ')}`
}
