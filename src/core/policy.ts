import type { Mission, MissionBudget } from './types.js'
import { requireThat as check } from './store.js'

/** Validate the local mission and fill in the execution limits used by every runner. */
export function policy(
  m: Mission,
): MissionBudget & { maxRuns: number; maxSteps: number; maxMinutes: number } {
  const u = new URL(m.url)
  check(
    ['http:', 'https:'].includes(u.protocol) &&
      ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname) &&
      !u.username &&
      !u.password,
    'Somente aplicação local autorizada',
  )
  check(['ticket', 'explore'].includes(m.mode) && m.prompt?.trim(), 'Modo ou missão inválidos')
  check(
    m.environment === 'lab' && m.authorized === true,
    'Defina environment=lab e authorized=true em uma missão local autorizada',
  )
  const { maxRuns = 12, maxSteps = 150, maxMinutes = 20 } = m.budget ?? {}
  for (const n of [maxRuns, maxSteps, maxMinutes])
    check(Number.isSafeInteger(n) && n > 0, 'Orçamento inválido')
  return { maxRuns, maxSteps, maxMinutes, ...m.budget }
}
