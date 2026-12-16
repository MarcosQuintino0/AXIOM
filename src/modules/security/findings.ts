import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { isRecord } from '../../contracts/record.js'
import type { FindingsFile } from '../../contracts/security.js'
import { parseFindings } from '../../contracts/security.js'
import { type LoadedMission, readJsonFile } from './mission.js'
import { fillFindings } from './report/defaults.js'

function optional(path: string): unknown {
  return existsSync(path) ? readJsonFile(path) : undefined
}

/** Fill the compact achados.json with mission data, tool runs and class defaults, then validate it strictly. */
export function completeFindings(
  loaded: LoadedMission,
  input: unknown,
  now = new Date(),
): FindingsFile {
  const executions = optional(join(loaded.dir, 'execucoes.json'))
  const candidates = optional(join(loaded.dir, 'candidatos.json'))
  const list =
    isRecord(candidates) && Array.isArray(candidates['candidatos']) ? candidates['candidatos'] : []
  const context = {
    mission: loaded.mission,
    executions: Array.isArray(executions) ? executions : [],
    candidateCount: list.length,
    sources: loaded.sources,
    now,
  }
  return parseFindings(fillFindings(input, context))
}
