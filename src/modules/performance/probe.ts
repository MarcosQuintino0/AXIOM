import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import type { Comparacao, Equivalencia } from '../../contracts/performance.js'
import { save } from '../../core/persistence/json.js'
import type { CompareOptions } from './compare.js'
import { diagnoseRunning, type RequestDiagnosis } from './diagnose.js'
import { collectResponses, compareResponses } from './equivalence.js'
import { healthUrl, type LoadedPerformanceMission } from './mission.js'
import { matchesApi, type ProbeFile } from './requests.js'
import { withServer } from './rounds.js'
import type { QueryCounts } from './verdict.js'

export interface ProbeResult {
  equivalencia: Equivalencia | null
  consultas: Comparacao['consultas']
  counts: QueryCounts | null
  notes: Record<string, string>
}

type Responses = Awaited<ReturnType<typeof collectResponses>>

async function probeOne(
  loaded: LoadedPerformanceMission,
  options: CompareOptions,
  file: ProbeFile,
  version: string,
): Promise<{ responses: Responses; diagnosis: RequestDiagnosis[] }> {
  const id = `${options.id}-${version}`
  const log = join(loaded.dir, 'diagnosticos', id + '.servidor.log')
  const base = loaded.mission.api.endereco
  const requests = file.requisicoes.filter((item) => matchesApi(item, options.api))
  return withServer(loaded, version, log, async (env) => {
    const responses = await collectResponses(file, base, env)
    const database = loaded.mission.banco!
    const diagnosis = requests.length
      ? await diagnoseRunning({ file, requests, base, database, env })
      : []
    mkdirSync(join(loaded.dir, 'diagnosticos'), { recursive: true })
    save(join(loaded.dir, 'diagnosticos', id + '.json'), {
      id,
      versao: version,
      saude: healthUrl(loaded.mission.api),
      requisicoes: diagnosis,
    })
    return { responses, diagnosis }
  })
}

/** Queries of the heaviest request of the original, plus the totals of every request. */
function queries(original: RequestDiagnosis[], changed: RequestDiagnosis[]) {
  if (!original.length) return { consultas: null, counts: null, notes: {} }
  const heaviest = original.reduce(
    (best, item, index) =>
      item.consultas_por_requisicao > (original[best]?.consultas_por_requisicao ?? 0)
        ? index
        : best,
    0,
  )
  const list = (items: RequestDiagnosis[]) =>
    items.map((item) => `${item.requisicao}: ${item.consultas_por_requisicao}`).join('; ')
  return {
    consultas: {
      original: original[heaviest]!.consultas,
      alterada: changed[heaviest]!.consultas,
    },
    counts: {
      original: original.map((item) => item.consultas_por_requisicao),
      alterada: changed.map((item) => item.consultas_por_requisicao),
    },
    notes: {
      consultas_medidas_em: original[heaviest]!.requisicao,
      consultas_por_requisicao_original: list(original),
      consultas_por_requisicao_alterada: list(changed),
    },
  }
}

/** Responses and queries of both versions, collected outside the measured time. */
export async function probeVersions(
  loaded: LoadedPerformanceMission,
  options: CompareOptions,
): Promise<ProbeResult> {
  const file = options.requisicoes
  if (!file) return { equivalencia: null, consultas: null, counts: null, notes: {} }
  const original = await probeOne(loaded, options, file, options.original)
  const changed = await probeOne(loaded, options, file, options.alterada)
  return {
    equivalencia: compareResponses(original.responses, changed.responses, file.ignorar),
    ...queries(original.diagnosis, changed.diagnosis),
  }
}
