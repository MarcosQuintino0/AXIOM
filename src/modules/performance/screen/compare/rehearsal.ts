import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import type { EnsaioDeTela, RodadaDeTela } from '../../../../contracts/screen-compare.js'
import { save } from '../../../../core/persistence/json.js'
import type { LoadedScreenMission } from '../../shared/screen-mission.js'
import { keepBehaviour, REHEARSAL_FOLDER } from './behaviour-reuse.js'
import { DECIDING, MEASURES } from './measures.js'
import { type CompareRequest, prepareComparison, type Prepared } from './prepare.js'
import {
  COMPARE_DEPS,
  compareBehaviourOnce,
  type CompareDeps,
  confirmBackends,
  roundOf,
  type Run,
} from './run.js'
import { backendWarnings, openState, saveState } from './session.js'
import { MIN_GAIN_PERCENT, shown } from './verdict.js'

export interface RehearsalResult {
  rehearsal: EnsaioDeTela
  text: string
}

type Answer = Pick<EnsaioDeTela, 'conclusao' | 'motivos' | 'valores'>

const no = (reason: string, valores: Answer['valores']): Answer => ({
  conclusao: 'nao-vale',
  motivos: [reason],
  valores,
})

/** Why the full proof is or is not worth running, from the behaviour and one round of each. */
function answer(run: Run, rounds: RodadaDeTela[]): Answer {
  const { prepared, state } = run
  const { key, minimum } = DECIDING[prepared.medida]
  const [before = null, after = null] = rounds.map((round) =>
    MEASURES[key]!.value(round.medidas[prepared.visita]),
  )
  const valores = { original: before, alterada: after }
  const behaviour = state.comportamento!
  const [found] = behaviour.reprovam
  if (found)
    return no(
      `o comportamento mudou em ${behaviour.reprovam.length} ponto(s), como ${found.tipo} em "${found.situacao}" (${found.janela}): ${found.alterada}`,
      valores,
    )
  if (!behaviour.leitura_confiavel)
    return no(
      `a leitura do comportamento não é confiável: ${behaviour.problemas[0] ?? 'acerte o roteiro'}`,
      valores,
    )
  if (before === null || after === null || before <= 0)
    return no(`não dá para decidir por ${prepared.medida}: não foi medida ou é zero`, valores)
  const gain = ((before - after) / before) * 100
  const change = `${MEASURES[key]!.label} de ${shown(key, before)} para ${shown(key, after)}`
  if (gain < MIN_GAIN_PERCENT || before - after < minimum)
    return no(`${change}: sem ganho que apareça em uma rodada`, valores)
  return { conclusao: 'vale-a-prova-completa', motivos: [change], valores }
}

async function measure(run: Run): Promise<RodadaDeTela[]> {
  const { loaded, prepared, state, deps } = run
  const rounds: RodadaDeTela[] = []
  await deps.backend(loaded, prepared, async () => {
    await compareBehaviourOnce(run)
    const { reprovam, leitura_confiavel } = state.comportamento!
    if (reprovam.length || !leitura_confiavel) return
    for (const version of [prepared.original, prepared.alterada]) {
      deps.progress?.(`ensaio: ${version}`)
      rounds.push(await roundOf(run, version, `ensaio-${version}`))
      saveState(prepared, state)
    }
  })
  await confirmBackends(run)
  return rounds
}

const describe = (
  { id, conclusao, motivos }: EnsaioDeTela,
  file: string,
  warnings: readonly string[],
) =>
  [
    `Ensaio ${id}: ${conclusao === 'nao-vale' ? 'NÃO VALE a prova completa' : 'VALE A PROVA COMPLETA'}`,
    ...motivos.map((reason) => '- ' + reason),
    'Isto não prova nada e não vira chamado: é uma rodada de cada versão, que oscila bastante.',
    ...warnings.map((warning) => 'Atenção: ' + warning),
    'Arquivo: ' + file,
  ].join('\n')

function placed(loaded: LoadedScreenMission, request: CompareRequest): Prepared {
  const prepared = prepareComparison(loaded, request)
  return { ...prepared, folder: join(loaded.dir, REHEARSAL_FOLDER, prepared.id) }
}

/** A few minutes to tell whether the full comparison is worth it. */
export async function rehearseScreens(
  loaded: LoadedScreenMission,
  request: CompareRequest,
  deps: CompareDeps = COMPARE_DEPS,
): Promise<RehearsalResult> {
  const prepared = placed(loaded, request)
  const state = openState(prepared)
  const run = { loaded, prepared, state, deps }
  mkdirSync(prepared.folder, { recursive: true })
  prepared.warnings.forEach((warning) => deps.progress?.('atenção: ' + warning))
  const rounds = await measure(run)
  keepBehaviour(prepared, state.comportamento!)
  const rehearsal: EnsaioDeTela = {
    formato: 'performance-ensaio-tela-v1',
    id: prepared.id,
    nome: prepared.script.nome,
    original: prepared.original,
    alterada: prepared.alterada,
    medida_principal: prepared.medida,
    visita_principal: prepared.visita,
    comportamento: state.comportamento!,
    ...answer(run, rounds),
  }
  const file = join(loaded.dir, REHEARSAL_FOLDER, prepared.id + '.json')
  save(file, rehearsal)
  return {
    rehearsal,
    text: describe(rehearsal, file, backendWarnings(Boolean(loaded.mission.api), state)),
  }
}
