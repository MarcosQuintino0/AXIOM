import { existsSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

import type { MissaoDeTela } from '../../../contracts/performance.js'
import { read } from '../../../core/persistence/json.js'
import {
  addressProblems,
  PerformanceMissionError,
  periodProblems,
  slug,
  sourceProblems,
  versionFolderProblems,
} from './mission.js'
import { parseScreenMission } from './mission-schema.js'

export interface LoadedScreenMission {
  mission: MissaoDeTela
  /** Folder that receives every artifact of the mission. */
  dir: string
  cwd: string
  /** Absolute read-only product sources. */
  sources: string[]
}

function parseFile(file: string, path: string): MissaoDeTela {
  if (!existsSync(file))
    throw new PerformanceMissionError(['arquivo de missão não encontrado: ' + path])
  let data: unknown
  try {
    data = read(file)
  } catch {
    throw new PerformanceMissionError(['o arquivo de missão não é um JSON válido: ' + path])
  }
  const { mission, problems } = parseScreenMission(data)
  if (!mission) throw new PerformanceMissionError(problems)
  return mission
}

/** Load, validate and authorize the screen side of a mission. Nothing runs when this throws. */
export function loadScreenMission(
  path: string,
  cwd = process.cwd(),
  now = new Date(),
): LoadedScreenMission {
  const mission = parseFile(resolve(cwd, path), path)
  const loaded: LoadedScreenMission = {
    mission,
    cwd,
    dir: resolve(cwd, '.qa', 'performance', slug(mission.produto)),
    sources: mission.fontes.map((entry) => resolve(cwd, entry)),
  }
  const reasons = [
    ...periodProblems(mission.autorizacao, now),
    ...(mission.api ? addressProblems(mission.api) : []),
    ...sourceProblems(loaded.sources, loaded.dir),
    ...versionFolderProblems(loaded, mission.frontend.versoes, 'frontend.versoes'),
    ...versionFolderProblems(loaded, mission.versoes),
  ]
  if (reasons.length) throw new PerformanceMissionError(reasons)
  mkdirSync(loaded.dir, { recursive: true })
  return loaded
}
