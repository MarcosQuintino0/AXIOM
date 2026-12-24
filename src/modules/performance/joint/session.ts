import { join } from 'node:path'

import type { ComportamentoDeTela, RodadaDeTela } from '../../../contracts/screen-compare.js'
import type { BlocoConjunto, Braco } from '../../../contracts/screen-joint.js'
import type { CompareDeps } from '../screen/compare/index.js'
import { openState, recordRound, saveState, type State } from '../screen/compare/session.js'
import type { RoundInput } from '../screen/measure/round.js'
import type { FrontendRun } from '../screen/measure/serve.js'
import type { LoadedScreenMission } from '../shared/screen-mission.js'
import type { JointBlock } from './measures.js'
import { dependentOrderOf, orderOf, usesNewApi, usesNewScreen } from './order.js'
import { JOINT_FOLDER, type JointPlan } from './prepare.js'

const TIMEOUT_MS = 45_000
/** Unmeasured visit pairs before each round, the same for every arm. */
const WARMUP = 1

export type Rounds = Partial<Record<Braco, RodadaDeTela>>

export interface JointState extends State {
  blocos?: Rounds[] | undefined
  comportamentoApi?: ComportamentoDeTela | undefined
}

export interface Run {
  loaded: LoadedScreenMission
  plan: JointPlan
  state: JointState
  deps: CompareDeps
}

/** Start or resume the progress of one joint comparison. */
export function openRun(loaded: LoadedScreenMission, plan: JointPlan, deps: CompareDeps): Run {
  const state: JointState = openState(plan.prepared)
  state.blocos ??= []
  return { loaded, plan, state, deps }
}

/** Keep what was measured so far. */
export const save = (run: Run) => saveState(run.plan.prepared, run.state)

/** Frontend version of one arm. */
export const screenOf = ({ plan }: Run, arm: Braco): string =>
  usesNewScreen(arm) ? plan.prepared.alterada : plan.prepared.original

/** Backend version of one arm. */
export const apiOf = ({ plan }: Run, arm: Braco): string =>
  usesNewApi(arm) ? plan.api.alterada : plan.api.original

/** Run the task with one backend version up; data is restored when it starts. */
export const withApi = <T>(run: Run, version: string, task: () => Promise<T>): Promise<T> =>
  run.deps.backend(run.loaded, { ...run.plan.prepared, versaoApi: version }, task)

/** How to serve one frontend version of this comparison. */
export const frontendRun = ({ plan }: Run, versao: string): FrontendRun => ({
  environment: plan.prepared.environment,
  script: plan.prepared.script,
  versao,
  logFile: join(plan.prepared.folder, `frontend-${versao}.log`),
})

/** Run the task with one frontend version up. */
export const withScreen = <T>(run: Run, versao: string, task: () => Promise<T>): Promise<T> =>
  run.deps.frontend(run.loaded, frontendRun(run, versao), task)

function roundInput({ loaded, plan: { prepared }, state }: Run): RoundInput {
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

/** One discarded visit of the original screen, so a backend just started is not measured cold. */
export const warmBackend = (run: Run) =>
  withScreen(run, run.plan.prepared.original, () =>
    run.deps.measure({ ...roundInput(run), visits: 1, warmup: 0, onlyMetrics: true }),
  )

/** Measure one round of an arm, whose backend is already up, and keep its raw visits. */
export async function roundOfArm(run: Run, arm: Braco, name: string): Promise<RodadaDeTela> {
  const versao = screenOf(run, arm)
  const { plan, state, deps } = run
  const round = await withScreen(run, versao, () =>
    recordRound(
      { prepared: plan.prepared, state, versao, name, input: roundInput(run) },
      deps.measure,
    ),
  )
  return { ...round, pasta: `${JOINT_FOLDER}/${plan.prepared.id}/${name}` }
}

/** Blocks with the four arms measured. */
export const completeBlocks = (state: JointState, orderAt: (block: number) => Braco[]) =>
  (state.blocos ?? []).flatMap((rounds, index): BlocoConjunto[] => {
    const { A, B, C, D } = rounds
    return A && B && C && D ? [{ ordem: orderAt(index), A, B, C, D }] : []
  })

/** Blocks with A, B and D measured, for a screen change that needs the changed API. */
export const completeDependentBlocks = (state: JointState) =>
  (state.blocos ?? []).flatMap((rounds, index): JointBlock[] => {
    const { A, B, D } = rounds
    return A && B && D ? [{ ordem: dependentOrderOf(index), A, B, D }] : []
  })

/** The finished blocks of this run, whatever its arms. */
export const blocksOf = ({ plan, state }: Run): JointBlock[] =>
  plan.dependent ? completeDependentBlocks(state) : completeBlocks(state, orderOf)
