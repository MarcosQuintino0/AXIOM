import { relative, sep } from 'node:path'

export const criticalFile = 'src/core/policy.ts'
export const pilotTargets = [criticalFile, 'src/tools/form-signals.ts'] as const
export const minimum = { combined: 80, critical: 90 } as const

export interface Observation {
  fileName: string
  status: string
}

/** Count every generated mutant. Timeouts, errors and untested code cannot earn credit. */
export function countMutants(mutants: readonly Observation[], target: number) {
  if (!mutants.length) throw new Error('No mutants were produced for a selected target.')
  const count = (status: string) => mutants.filter((entry) => entry.status === status).length
  const killed = count('Killed')
  const survived = count('Survived')
  const noCoverage = count('NoCoverage')
  const timeout = count('Timeout')
  const other = mutants.length - killed - survived - noCoverage - timeout
  const generated = mutants.length
  return {
    generated,
    killed,
    survived,
    noCoverage,
    timeout,
    other,
    killedPercent: Number(((100 * killed) / generated).toFixed(2)),
    calibrationTarget: target,
    meetsTarget: 100 * killed >= target * generated,
  }
}

/** Keep calibration by file separate from the weighted total, and fail on scope drift. */
export function summarizePilot(mutants: readonly Observation[], targets: readonly string[]) {
  const rows = mutants.map((item) => ({
    ...item,
    fileName: relative(process.cwd(), item.fileName).split(sep).join('/'),
  }))
  if (rows.some((row) => !targets.includes(row.fileName)))
    throw new Error('Unplanned source in mutation sample.')
  const files = targets.map((file) => {
    const selected = rows.filter((row) => row.fileName === file)
    return {
      file,
      ...countMutants(selected, file === criticalFile ? minimum.critical : minimum.combined),
    }
  })
  return { files, total: countMutants(rows, minimum.combined) }
}
