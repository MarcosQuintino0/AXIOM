import { codeSecurity } from './areas/code-security.js'
import { commandGuard } from './areas/command-guard.js'
import { exploration } from './areas/exploration.js'
import { performanceClues } from './areas/performance-clues.js'
import { performanceVerdict } from './areas/performance-verdict.js'
import type { Reading } from './report.js'
import type { Area, Case } from './types.js'

export const AREAS: readonly Area[] = [
  exploration,
  codeSecurity,
  performanceClues,
  performanceVerdict,
  commandGuard,
]

function attempt(item: Case) {
  try {
    return item.check()
  } catch {
    return 0
  }
}

/**
 * Read every case twice against the product under `root`. An area whose product code cannot be
 * loaded is skipped and listed, so a previous delivery without it does not count as worse.
 */
export async function measure(root: string) {
  const readings: Reading[] = []
  const skipped: string[] = []
  for (const area of AREAS) {
    let cases: Case[]
    try {
      cases = await area.cases(root)
    } catch {
      skipped.push(area.name)
      continue
    }
    for (const item of cases) {
      const first = attempt(item)
      const second = attempt(item)
      readings.push({
        area: area.name,
        id: `${area.name}/${item.id}`,
        defect: item.defect,
        right: Math.min(first, second),
        total: item.total ?? 1,
        unstable: first !== second,
      })
    }
  }
  return { readings, skipped }
}
