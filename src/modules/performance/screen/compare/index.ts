import { mkdirSync, writeFileSync } from 'node:fs'
import { cpus, freemem, platform, release, totalmem } from 'node:os'
import { join } from 'node:path'

import type { ComparacaoDeTela, ParDeTela } from '../../../../contracts/screen-compare.js'
import { save } from '../../../../core/persistence/json.js'
import { saveDiff } from '../../shared/diff.js'
import type { LoadedScreenMission } from '../../shared/screen-mission.js'
import { withServer } from '../../shared/versions.js'
import { type BehaviorInput, compareBehavior } from '../behavior/index.js'
import { assertIdle, assertSameBackend } from '../index.js'
import type { MeasureRound } from '../measure/index.js'
import { measureRound, type RoundInput } from '../measure/round.js'
import { type FrontendRun, withFrontend } from '../measure/serve.js'
import { describeComparison } from './describe.js'
import { measureLines } from './measures.js'
import {
  type CompareRequest,
  prepareComparison,
  type Prepared,
  STABILITY_ROUNDS,
} from './prepare.js'
import { openState, recordRound, saveState, type State } from './session.js'
import {
  cannotProve,
  judgeScreen,
  needsExtraRound,
  stabilityOf,
  summarizeScreenPairs,
} from './verdict.js'

export { type CompareRequest, DEFAULT_PAIRS, DEFAULT_VISITS } from './prepare.js'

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

interface Run {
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

function roundOf(run: Run, versao: string, name: string) {
  const { loaded, prepared, state, deps } = run
  return deps.frontend(loaded, frontendRun(run, versao), () =>
    recordRound({ prepared, state, versao, name, input: roundInput(run) }, deps.measure),
  )
}

async function compareBehaviourOnce(run: Run): Promise<void> {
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

/** Order of the two arms of round `index`: A B, B A, A B... */
const armOrder = (index: number) =>
  index % 2 === 0 ? (['a', 'b'] as const) : (['b', 'a'] as const)

async function stabilityRound(run: Run, index: number): Promise<void> {
  const { prepared, state, deps } = run
  for (const arm of armOrder(index)) {
    if (state.estabilidade[arm].length > index) continue
    deps.progress?.(`estabilidade ${index + 1} (${arm}): ${prepared.original}`)
    state.estabilidade[arm].push(await roundOf(run, prepared.original, `estab-${index + 1}${arm}`))
    saveState(prepared, state)
  }
}

const judged = ({ prepared, state }: Run) =>
  stabilityOf(state.estabilidade, { medida: prepared.medida, visita: prepared.visita })

async function measureStability(run: Run): Promise<boolean> {
  for (let index = 0; index < STABILITY_ROUNDS; index++) await stabilityRound(run, index)
  // One more round per arm lets the median drop a single spike, such as a system update.
  if (wantsExtraRound(run)) {
    run.deps.progress?.('a máquina oscilou: mais uma rodada de cada lado')
    await stabilityRound(run, STABILITY_ROUNDS)
  }
  return judged(run).estavel
}

/** Never once pairs exist: the noise they are judged against was already settled. */
const wantsExtraRound = ({ prepared, state }: Run) =>
  !state.pares.length &&
  needsExtraRound(
    state.estabilidade,
    { medida: prepared.medida, visita: prepared.visita },
    STABILITY_ROUNDS,
  )

async function measurePair(run: Run, index: number): Promise<ParDeTela> {
  const { prepared, deps } = run
  const names = { a: prepared.original, b: prepared.alterada }
  const rounds: Partial<ParDeTela> = {}
  for (const arm of armOrder(index)) {
    const side = arm === 'a' ? 'original' : 'alterada'
    deps.progress?.(`par ${index + 1}/${prepared.pares}: ${names[arm]}`)
    rounds[side] = await roundOf(run, names[arm], `par-${index + 1}-${side}`)
  }
  return {
    ordem: index % 2 === 0 ? 'original-alterada' : 'alterada-original',
    original: rounds.original!,
    alterada: rounds.alterada!,
  }
}

function environment({ prepared, state }: Run): Record<string, string> {
  return {
    sistema: `${platform()} ${release()}`,
    processador: `${cpus()[0]?.model ?? 'desconhecido'} (${cpus().length} núcleos)`,
    memoria_gb: String(Math.round(totalmem() / 2 ** 30)),
    memoria_livre_gb: (freemem() / 2 ** 30).toFixed(1),
    navegador: state.navegador ?? '',
    visitas_por_rodada: String(prepared.visits),
    ...(prepared.warnings.length ? { avisos: prepared.warnings.join(' ') } : {}),
  }
}

/** The comparison as it stands; a partial one says that it is incomplete. */
function assemble(run: Run, mudanca: ComparacaoDeTela['mudanca']): ComparacaoDeTela {
  const { loaded, prepared, state } = run
  const deciding = { medida: prepared.medida, visita: prepared.visita }
  const sides = {
    arms: state.estabilidade,
    original: state.pares.map((pair) => pair.original),
    alterada: state.pares.map((pair) => pair.alterada),
  }
  const estabilidade = judged(run)
  const result: ComparacaoDeTela = {
    formato: 'performance-comparacao-tela-v1',
    id: prepared.id,
    nome: prepared.script.nome,
    caminho: prepared.script.caminho,
    perfil: prepared.script.perfil,
    original: prepared.original,
    alterada: prepared.alterada,
    versao_api: loaded.mission.api ? prepared.versaoApi : null,
    medida_principal: prepared.medida,
    visita_principal: prepared.visita,
    estabilidade,
    pares: state.pares,
    resumo: summarizeScreenPairs(state.pares, deciding),
    medidas: {
      primeira: measureLines(sides, 'primeira'),
      retorno: measureLines(sides, 'retorno'),
    },
    comportamento: state.comportamento ?? null,
    mudanca,
    veredito: { situacao: 'inconclusivo', motivos: [] },
    ambiente: environment(run),
  }
  return { ...result, veredito: judgeScreen({ ...result, ...deciding }) }
}

const incomplete = (result: ComparacaoDeTela, total: number): ComparacaoDeTela => ({
  ...result,
  veredito: {
    situacao: 'inconclusivo',
    motivos: [
      `comparação INCOMPLETA: ${result.pares.length} de ${total} pares; repita o comando com o mesmo --id`,
    ],
  },
})

const resultFile = ({ loaded, prepared }: Run) =>
  join(loaded.dir, 'comparacoes-de-tela', prepared.id + '.json')

/** With the backend stopped, a frontend that still answers has another backend behind it. */
async function confirmBackends(run: Run): Promise<void> {
  const { loaded, prepared, state, deps } = run
  const api = loaded.mission.api?.endereco
  if (!api || !prepared.versaoApi) return
  const { environment: place, script } = prepared
  for (const versao of [prepared.original, prepared.alterada])
    await deps.frontend(loaded, frontendRun(run, versao), () =>
      deps.confirmBackend(
        { api, environment: place, script: { caminho: script.caminho } },
        { visitas: (state.chamadas[versao] ?? []).map((endereco) => ({ endereco })) },
      ),
    )
}

/**
 * Behaviour first: a change the user would notice, or a script that does not work, ends the run
 * before spending time on numbers that could prove nothing.
 */
async function measureAll(run: Run, mudanca: ComparacaoDeTela['mudanca']): Promise<boolean> {
  await compareBehaviourOnce(run)
  const { reprovam, leitura_confiavel } = run.state.comportamento!
  if (reprovam.length || !leitura_confiavel) return false
  if (!(await measureStability(run))) return false
  const { medida, visita } = run.prepared
  const lost = () => cannotProve(run.state.pares, { medida, visita })
  for (let index = run.state.pares.length; index < run.prepared.pares && !lost(); index++) {
    run.state.pares.push(await measurePair(run, index))
    saveState(run.prepared, run.state)
    save(resultFile(run), incomplete(assemble(run, mudanca), run.prepared.pares))
  }
  return true
}

export interface CompareResult {
  comparison: ComparacaoDeTela
  text: string
}

/** Compare two frontend versions of one screen: behaviour, stability, then alternating pairs. */
export async function compareScreens(
  loaded: LoadedScreenMission,
  request: CompareRequest,
  deps: CompareDeps = COMPARE_DEPS,
): Promise<CompareResult> {
  const prepared = prepareComparison(loaded, request)
  const state = openState(prepared)
  const run = { loaded, prepared, state, deps }
  prepared.warnings.forEach((warning) => deps.progress?.('atenção: ' + warning))
  mkdirSync(join(loaded.dir, 'comparacoes-de-tela'), { recursive: true })
  const mudanca = saveDiff(loaded, prepared.id, prepared.change, 'comparacoes-de-tela')
  writeFileSync(join(prepared.folder, 'roteiro.json'), JSON.stringify(prepared.script, null, 2))
  saveState(prepared, state)
  if (!state.completo) {
    // Every step skips what is already saved, so this also finishes an interrupted run.
    await deps.backend(loaded, prepared, () => measureAll(run, mudanca))
    await confirmBackends(run)
    state.completo = true
    saveState(prepared, state)
  }
  const comparison = assemble(run, mudanca)
  save(resultFile(run), comparison)
  return { comparison, text: describeComparison(comparison, resultFile(run)) }
}
