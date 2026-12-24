import path from 'node:path'

import type { PerformanceMission, PerformanceVersion } from '../../../contracts/performance.js'
import { isRecord } from '../../../contracts/record.js'
import { read } from '../../../core/persistence/json.js'
import { loadPerformanceMission } from '../shared/mission.js'
import { loadScreenMission } from '../shared/screen-mission.js'

/**
 * What the reports need from a mission. A full API mission fits as it is; a screen-only mission has
 * no API limits, and `frontend` names the versions a screen comparison may measure.
 */
export interface ReportMission {
  cwd: string
  /** Mission evidence folder. */
  dir: string
  sources: string[]
  mission: {
    produto: string
    versoes: Record<string, Pick<PerformanceVersion, 'descricao'> & Partial<PerformanceVersion>>
    pasta_k6?: string | undefined
    segredos_k6?: string[] | undefined
    limites?: PerformanceMission['limites'] | undefined
    frontend?: { versoes: Record<string, unknown> } | undefined
  }
}

function declared(file: string): Record<string, unknown> {
  try {
    const value = read<unknown>(file)
    return isRecord(value) ? value : {}
  } catch {
    return {} // The loader below tells what is wrong with the file.
  }
}

/** Load the mission with the loader its blocks ask for: API, screen or both. */
export function loadReportMission(file: string, cwd = process.cwd()): ReportMission {
  const raw = declared(path.resolve(cwd, file))
  const screen = raw.frontend !== undefined
  if (screen && raw.limites === undefined && raw.pasta_k6 === undefined)
    return loadScreenMission(file, cwd)
  const loaded = loadPerformanceMission(file, cwd)
  if (!screen) return loaded
  const { frontend } = loadScreenMission(file, cwd).mission
  return { ...loaded, mission: { ...loaded.mission, frontend } }
}
