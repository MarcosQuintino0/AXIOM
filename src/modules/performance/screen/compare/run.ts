import { join } from 'node:path'

import type { ComparacaoDeTela } from '../../../../contracts/screen-compare.js'
import type { LoadedScreenMission } from '../../shared/screen-mission.js'
import { withServer } from '../../shared/versions.js'
import { type BehaviorInput, compareBehavior } from '../behavior/index.js'
import { assertIdle, assertSameBackend } from '../index.js'
import type { MeasureRound } from '../measure/index.js'
import { measureRound, type RoundInput } from '../measure/round.js'
import { type FrontendRun, withFrontend } from '../measure/serve.js'
import { UNKNOWN_BACKEND } from '../measure/summary.js'
import type { Prepared } from './prepare.js'
import { recordRound, saveState, type State } from './session.js'

const TIMEOUT_MS = 45_000
/** Unmeasured visits before each round, the same for both versions. */
const WARMUP = 1

/** Steps that touch processes and browsers, replaceable in tests. */
export interface CompareDeps {
  measure: MeasureRound
  frontend: typeof withFrontend
  backend: <T>(
    loaded: LoadedScreenMission,
    prepared: Prepared,
    task: () => Promise<T>,
  ) => Promise<T>
  behaviour: (input: BehaviorInput) => Promise<NonNullable<ComparacaoDeTela['comportamento']>>
  confirmBackend: typeof assertSameBackend
  progress?: (message: string) => void
}

/** The backend version is started once and kept for the whole comparison. */
async function withBackendUp<T>(
  loaded: LoadedScreenMission,
  { versaoApi, folder }: Prepared,
  task: () => Promise<T>,
): Promise<T> {
  const { api } = loaded.mission
  if (!api || !versaoApi) return task()
  await assertIdle(api)
  const startable = { cwd: loaded.cwd, mission: { ...loaded.mission, api } }
  return withServer(startable, versaoApi, join(folder, 'servidor.log'), task)
}

export const COMPARE_DEPS: CompareDeps = {
  measure: measureRound,
  frontend: withFrontend,
  backend: withBackendUp,
  behaviour: compareBehavior,
  confirmBackend: assertSameBackend,
}

export interface Run {
  loaded: LoadedScreenMission
  prepared: Prepared
  state: State
  deps: CompareDeps
}

const frontendRun = ({ prepared }: Run, versao: string): FrontendRun => ({
  environment: prepared.environment,
  script: prepared.script,
  versao,
  logFile: join(prepared.folder, `frontend-${versao}.log`),
})

function roundInput({ loaded, prepared, state }: Run): RoundInput {
  const api = loaded.mission.api?.endereco
  return {
    environment: prepared.environment,
    ...(api ? { api } : {}),
    steps: prepared.steps,
    ready: prepared.script.pronto,
    timeoutMs: TIMEOUT_MS,
    path: prepared.script.caminho,
    profile: prepared.script.perfil,
    visits: prepared.visits,
    warmup: WARMUP,
    onlyMetrics: state.enxuto ?? false,
  }
}

export function roundOf(run: Run, versao: string, name: string) {
  const { loaded, prepared, state, deps } = run
  return deps.frontend(loaded, frontendRun(run, versao), () =>
    recordRound({ prepared, state, versao, name, input: roundInput(run) }, deps.measure),
  )
}

export async function compareBehaviourOnce(run: Run): Promise<void> {
  const { loaded, prepared, state, deps } = run
  if (state.comportamento) return
  deps.progress?.('conferindo o comportamento das duas versões')
  const api = loaded.mission.api?.endereco
  state.comportamento = await deps.behaviour({
    environment: prepared.environment,
    ...(api ? { api } : {}),
    script: prepared.script,
    steps: prepared.steps,
    secrets: prepared.secrets,
    evidenceDir: prepared.folder,
    serve: (side, task) =>
      deps.frontend(
        loaded,
        frontendRun(run, side === 'original' ? prepared.original : prepared.alterada),
        task,
      ),
  })
  saveState(prepared, state)
}

/** With the backend stopped, a frontend that still answers has another backend behind it. */
export async function confirmBackends(run: Run): Promise<void> {
  const { loaded, prepared, state, deps } = run
  const api = loaded.mission.api?.endereco
  if (!api) {
    // Without the address nothing tells where the frontend sends the calls to.
    if (Object.values(state.chamadas).some((calls) => calls.length))
      prepared.warnings.push(UNKNOWN_BACKEND)
    return
  }
  if (!prepared.versaoApi) return
  const { environment: place, script } = prepared
  for (const versao of [prepared.original, prepared.alterada])
    await deps.frontend(loaded, frontendRun(run, versao), () =>
      deps.confirmBackend(
        { api, environment: place, script: { caminho: script.caminho } },
        { visitas: (state.chamadas[versao] ?? []).map((endereco) => ({ endereco })) },
      ),
    )
}
