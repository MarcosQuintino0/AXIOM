/** How each outcome reads to the person, with its icon. */
import type { LucideName, Tone } from '../design/components.js'
import type { Outcome } from '../missions/model.js'

/** Generic names, for lists. The page of the result tells what really happened. */
export const outcomes: Record<Outcome, { tone: Tone; icon: LucideName; title: string }> = {
  passed: { tone: 'pass', icon: 'circle-check', title: 'Critérios atendidos nos casos testados' },
  failed: { tone: 'fail', icon: 'bug', title: 'Defeito do produto' },
  unknown: { tone: 'warn', icon: 'circle-help', title: 'Inconclusivo' },
}
