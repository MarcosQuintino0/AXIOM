import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

import type {
  ComportamentoDeTela,
  ParDeTela,
  RodadaDeTela,
} from '../../../../contracts/screen-compare.js'
import { read, save } from '../../../../core/persistence/json.js'
import { now } from '../../../../core/shared/clock.js'
import type { MeasureRound } from '../measure/index.js'
import type { Round, RoundInput } from '../measure/round.js'
import { deepMask } from '../measure/store.js'
import { summarize, UNKNOWN_BACKEND } from '../measure/summary.js'
import { maskText } from '../privacy.js'
import { failedRoutes } from './failures.js'
import type { Arms } from './measures.js'
import type { Prepared } from './prepare.js'

/** What is already done, saved after every step so that an interrupted run can continue. */
export interface State {
  impressao: string
  comportamento?: ComportamentoDeTela | undefined
  estabilidade: Arms
  pares: ParDeTela[]
  /** Data calls of each version, to confirm at the end which backend answered them. */
  chamadas: Record<string, string[]>
  navegador?: string | undefined
  /** Set only after the last check; until then a repeated command continues the run. */
  completo?: boolean | undefined
  /** Rounds collect only numbers. A run keeps measuring the way it started. */
  enxuto?: boolean | undefined
}

const stateFile = (folder: string) => join(folder, 'andamento.json')

/** Continue the same comparison, or start it; an id is never reused for other content. */
export function openState(prepared: Prepared): State {
  const file = stateFile(prepared.folder)
  if (!existsSync(file)) {
    mkdirSync(prepared.folder, { recursive: true })
    return {
      impressao: prepared.fingerprint,
      estabilidade: { a: [], b: [] },
      pares: [],
      chamadas: {},
      enxuto: true,
    }
  }
  const known = read<State>(file)
  if (known.impressao !== prepared.fingerprint)
    throw new Error(
      `A comparação "${prepared.id}" já existe com outra versão, roteiro, perfil, medida ou quantidade. Use outro --id.`,
    )
  return known
}

/** Keep what was measured so far, so a stopped comparison can continue. */
export const saveState = (prepared: Prepared, state: State) =>
  save(stateFile(prepared.folder), state)

/** Said when a screen brings data and the mission does not tell from which backend. */
export const backendWarnings = (hasApi: boolean, state: State): string[] =>
  !hasApi && Object.values(state.chamadas).some((calls) => calls.length) ? [UNKNOWN_BACKEND] : []

/** Data calls of one round, without static files. */
const dataCalls = (round: Round) =>
  round.visits
    .flatMap((item) => item.requests)
    .filter((request) => request.type === 'XHR' || request.type === 'Fetch')
    .map((request) => request.url)
    .filter((url) => !/\.\w{1,5}$/.test(new URL(url).pathname))

export interface RoundOrder {
  prepared: Prepared
  state: State
  versao: string
  /** Folder name of the round, unique inside the comparison. */
  name: string
  input: RoundInput
}

/** Measure one round of the version already being served and keep its raw visits. */
export async function recordRound(
  { prepared, state, versao, name, input }: RoundOrder,
  measure: MeasureRound,
): Promise<RodadaDeTela> {
  const inicio = now()
  const round = await measure(input)
  const summary = summarize(round.visits)
  const folder = join(prepared.folder, name)
  mkdirSync(folder, { recursive: true })
  const visits = deepMask(summary.visitas, prepared.secrets)
  save(join(folder, 'visitas.json'), visits)
  const calls = dataCalls(round).map((url) => maskText(url, prepared.secrets))
  state.chamadas[versao] = [...new Set([...(state.chamadas[versao] ?? []), ...calls])]
  state.navegador = round.browser
  const falhas = failedRoutes(visits)
  return {
    versao,
    inicio,
    medidas: summary.mediana,
    pasta: `comparacoes-de-tela/${prepared.id}/${name}`,
    ...(Object.keys(falhas).length ? { falhas } : {}),
  }
}
