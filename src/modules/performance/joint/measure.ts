import type { ComportamentoDeTela } from '../../../contracts/screen-compare.js'
import type { Braco } from '../../../contracts/screen-joint.js'
import { EARLY_PAIRS, settledEarly } from '../screen/compare/early-stop.js'
import { STABILITY_ROUNDS } from '../screen/compare/prepare.js'
import { MIN_PAIRS, needsExtraRound, stabilityOf } from '../screen/compare/verdict.js'
import { backendGroups, dependentOrderOf, orderOf } from './order.js'
import {
  apiOf,
  blocksOf,
  roundOfArm,
  type Run,
  save,
  screenOf,
  warmBackend,
  withApi,
  withScreen,
} from './session.js'
import { pairsOf } from './verdict.js'

/** Behaviour of the original against one arm, each side with its own backend and screen. */
async function behaviourAgainst(run: Run, arm: Braco): Promise<ComportamentoDeTela> {
  const { loaded, plan, deps } = run
  const { prepared } = plan
  const api = loaded.mission.api?.endereco
  return deps.behaviour({
    environment: prepared.environment,
    ...(api ? { api } : {}),
    script: prepared.script,
    steps: prepared.steps,
    secrets: prepared.secrets,
    evidenceDir: `${prepared.folder}/ate-${arm}`,
    // The calls the script expects to change belong to the screen change, not to the API alone.
    ...(arm === 'B' ? { declared: [] } : {}),
    serve: (side, task) => {
      const chosen = side === 'original' ? 'A' : arm
      return withApi(run, apiOf(run, chosen), () => withScreen(run, screenOf(run, chosen), task))
    },
  })
}

/** Both changes first: a change the user would notice is refused before spending time on numbers. */
async function compareBehaviour(run: Run): Promise<void> {
  const { state, deps } = run
  if (!state.comportamento) {
    deps.progress?.('conferindo o comportamento: original e as duas mudanças')
    state.comportamento = await behaviourAgainst(run, 'D')
    save(run)
  }
  if (!state.comportamentoApi) {
    deps.progress?.('conferindo o comportamento: original e só a mudança da API')
    state.comportamentoApi = await behaviourAgainst(run, 'B')
    save(run)
  }
}

async function stabilityRound(run: Run, index: number): Promise<void> {
  const { state, deps } = run
  const arms = index % 2 === 0 ? (['a', 'b'] as const) : (['b', 'a'] as const)
  for (const arm of arms) {
    if (state.estabilidade[arm].length > index) continue
    deps.progress?.(`estabilidade ${index + 1} (${arm}): original nos dois lados`)
    state.estabilidade[arm].push(await roundOfArm(run, 'A', `estab-${index + 1}${arm}`))
    save(run)
  }
}

const stable = ({ state, plan }: Run) => stabilityOf(state.estabilidade, plan.prepared).estavel

/** The original against itself, with one backend kept up and warmed. */
async function measureStability(run: Run): Promise<boolean> {
  const { estabilidade, blocos } = run.state
  const done = Math.min(estabilidade.a.length, estabilidade.b.length)
  // One more round per arm lets the median drop a spike; never once blocks were measured.
  const extra = () =>
    !blocos?.length && needsExtraRound(estabilidade, run.plan.prepared, STABILITY_ROUNDS)
  if (done > STABILITY_ROUNDS || (done === STABILITY_ROUNDS && !extra())) return stable(run)
  await withApi(run, run.plan.api.original, async () => {
    await warmBackend(run)
    for (let index = 0; index < STABILITY_ROUNDS; index++) await stabilityRound(run, index)
    if (extra()) {
      run.deps.progress?.('a máquina oscilou: mais uma rodada de cada lado')
      await stabilityRound(run, STABILITY_ROUNDS)
    }
  })
  return stable(run)
}

async function measureBlock(run: Run, index: number): Promise<void> {
  const { state, plan, deps } = run
  const rounds = ((state.blocos ??= [])[index] ??= {})
  for (const group of backendGroups((plan.dependent ? dependentOrderOf : orderOf)(index))) {
    const missing = group.filter((arm) => !rounds[arm])
    if (!missing.length) continue
    await withApi(run, apiOf(run, missing[0]!), async () => {
      await warmBackend(run)
      for (const arm of missing) {
        deps.progress?.(`bloco ${index + 1}/${plan.prepared.pares}, braço ${arm}`)
        rounds[arm] = await roundOfArm(run, arm, `par-${index + 1}-${arm}`)
        save(run)
      }
    })
  }
}

/** With the backend stopped, a frontend that still answers has another backend behind it. */
async function confirmBackends(run: Run): Promise<void> {
  const { loaded, plan, state, deps } = run
  const api = loaded.mission.api!.endereco
  const { environment, script, original, alterada } = plan.prepared
  for (const versao of [original, alterada])
    await withScreen(run, versao, () =>
      deps.confirmBackend(
        { api, environment, script: { caminho: script.caminho } },
        { visitas: (state.chamadas[versao] ?? []).map((endereco) => ({ endereco })) },
      ),
    )
}

/** A large and clear gain of both changes together ends the run at the checkpoint. */
function stopsEarly(run: Run): boolean {
  const { prepared } = run.plan
  const blocks = blocksOf(run)
  if (prepared.pares > MIN_PAIRS || blocks.length !== EARLY_PAIRS) return false
  return settledEarly({
    pares: pairsOf(blocks, 'A', 'D'),
    estabilidade: stabilityOf(run.state.estabilidade, prepared),
    medida: prepared.medida,
    visita: prepared.visita,
  })
}

/** Behaviour, stability and the arms; every step skips what is already saved. */
export async function measureJoint(run: Run, saved: () => void): Promise<void> {
  await compareBehaviour(run)
  const { reprovam, leitura_confiavel } = run.state.comportamento!
  if (!reprovam.length && leitura_confiavel && (await measureStability(run)))
    for (let index = 0; index < run.plan.prepared.pares && !stopsEarly(run); index++) {
      await measureBlock(run, index)
      saved()
    }
  await confirmBackends(run)
}
