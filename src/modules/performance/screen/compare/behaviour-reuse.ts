import { cpSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

import type { ComportamentoDeTela } from '../../../../contracts/screen-compare.js'
import { read, save } from '../../../../core/persistence/json.js'
import type { LoadedScreenMission } from '../../shared/screen-mission.js'
import type { Prepared } from './prepare.js'
import type { State } from './session.js'

/** Rehearsals live apart, so no report and no full run ever reads their numbers. */
export const REHEARSAL_FOLDER = 'ensaios-de-tela'

interface Kept {
  chave: string
  comportamento: ComportamentoDeTela
}

const keptFile = (folder: string) => join(folder, 'comportamento.json')

/** Keep the behaviour check of a rehearsal for the full run of the same id. */
export const keepBehaviour = (prepared: Prepared, comportamento: ComportamentoDeTela) =>
  save(keptFile(prepared.folder), { chave: prepared.behaviourKey, comportamento } satisfies Kept)

/**
 * Take the behaviour check of the rehearsal with the same id, when it passed and nothing it read
 * changed. Measurements are never taken: that would let a lucky rehearsal pick the result.
 */
export function reuseBehaviour(
  loaded: LoadedScreenMission,
  prepared: Prepared,
  state: State,
): void {
  const folder = join(loaded.dir, REHEARSAL_FOLDER, prepared.id)
  if (state.comportamento || !existsSync(keptFile(folder))) return
  const { chave, comportamento } = read<Kept>(keptFile(folder))
  const passed = comportamento.leitura_confiavel && !comportamento.reprovam.length
  if (chave !== prepared.behaviourKey || !passed) return
  for (const { arquivo } of comportamento.imagens) {
    const target = join(prepared.folder, arquivo)
    mkdirSync(dirname(target), { recursive: true })
    cpSync(join(folder, arquivo), target)
  }
  state.comportamento = comportamento
}
