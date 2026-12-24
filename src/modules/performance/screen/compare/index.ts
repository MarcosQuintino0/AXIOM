import { mkdirSync, writeFileSync } from 'node:fs'
import { cpus, freemem, platform, release, totalmem } from 'node:os'
import { join } from 'node:path'

import type { ComparacaoDeTela, ParDeTela } from '../../../../contracts/screen-compare.js'
import { save } from '../../../../core/persistence/json.js'
import { saveDiff } from '../../shared/diff.js'
import type { LoadedScreenMission } from '../../shared/screen-mission.js'
import { reuseBehaviour } from './behaviour-reuse.js'
import { describeComparison } from './describe.js'
import { EARLY_PAIRS, settledEarly } from './early-stop.js'
import { measureLines } from './measures.js'
import { type CompareRequest, prepareComparison, STABILITY_ROUNDS } from './prepare.js'
import {
  COMPARE_DEPS,
  compareBehaviourOnce,
  type CompareDeps,
  confirmBackends,
  roundOf,
  type Run,
} from './run.js'
import { backendWarnings, openState, saveState } from './session.js'
import {
  cannotProve,
  judgeScreen,
  MIN_PAIRS,
  needsExtraRound,
  stabilityOf,
  summarizeScreenPairs,
} from './verdict.js'

export { type CompareRequest, DEFAULT_PAIRS, DEFAULT_VISITS } from './prepare.js'
export { type RehearsalResult, rehearseScreens } from './rehearsal.js'
export { COMPARE_DEPS, type CompareDeps } from './run.js'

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

const judged = ({ prepared, state }: Pick<Run, 'prepared' | 'state'>) =>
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

function environment({ loaded, prepared, state }: Run): Record<string, string> {
  const avisos = [...prepared.warnings, ...backendWarnings(Boolean(loaded.mission.api), state)]
  return {
    sistema: `${platform()} ${release()}`,
    processador: `${cpus()[0]?.model ?? 'desconhecido'} (${cpus().length} núcleos)`,
    memoria_gb: String(Math.round(totalmem() / 2 ** 30)),
    memoria_livre_gb: (freemem() / 2 ** 30).toFixed(1),
    navegador: state.navegador ?? '',
    visitas_por_rodada: String(prepared.visits),
    ...(avisos.length ? { avisos: avisos.join(' ') } : {}),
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

/** A large and clear gain ends the run at the checkpoint, unless more pairs were asked for. */
function stopsEarly({ prepared, state }: Run): boolean {
  if (prepared.pares > MIN_PAIRS || state.pares.length !== EARLY_PAIRS) return false
  return settledEarly({
    pares: state.pares,
    estabilidade: judged({ prepared, state }),
    medida: prepared.medida,
    visita: prepared.visita,
  })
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
  const enough = () => stopsEarly(run)
  for (
    let index = run.state.pares.length;
    index < run.prepared.pares && !lost() && !enough();
    index++
  ) {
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
  reuseBehaviour(loaded, prepared, state)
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
