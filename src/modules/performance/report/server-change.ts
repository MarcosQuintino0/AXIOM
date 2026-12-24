/** The backend side of a screen correction, taken from the versions of the mission. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { PerformanceVersion } from '../../../contracts/performance.js'
import type { AchadoDeTela, MudancaNoServidor } from '../../../contracts/screen-finding.js'
import { diffVersions, nothingToCompare, withoutGenerated } from '../shared/diff.js'
import { BASELINE_VERSION } from '../shared/mission.js'
import { isDependent } from './joint-arms.js'
import type { LoadedWhole } from './joint-model.js'
import type { ReportMission } from './mission.js'
import type { ScreenEvidence } from './screen-evidence.js'
import type { Problems } from './shape.js'

export interface ServerChange extends MudancaNoServidor {
  /** Server version the change is compared with. */
  original: string
  /** Masked diff between the two folders. */
  diff: string
  /** Where the report writes the complete diff, relative to the evidence folder. */
  arquivo: string
}

export const SERVER_FOLDER = 'diffs-do-servidor'

export interface ServerSource {
  loaded: ReportMission
  /** Whole screen measurements, which also prove a server version. */
  wholes: readonly LoadedWhole[]
}

/** What the report needs to tell the server side of the screen findings. */
export const serverSource = (
  loaded: ReportMission,
  wholes: readonly LoadedWhole[],
): ServerSource => ({ loaded, wholes })

interface Measured {
  original: string
  /** Server diff saved by a whole screen measurement. */
  saved?: string
  /** The new screen does not run on the current server. */
  needed?: boolean
}

/** How the server version was measured with this screen; null when it never was. */
function measuredWith(
  { wholes }: ServerSource,
  achado: AchadoDeTela,
  evidence: ScreenEvidence,
): Measured | null {
  const versao = achado.servidor!.versao
  const whole = wholes.find(
    ({ entrada, comparison }) =>
      entrada.tela === achado.id && comparison.versoes.api.alterada === versao,
  )
  if (whole)
    return {
      original: whole.comparison.versoes.api.original,
      saved: whole.comparison.mudancas.api.arquivo,
      needed: isDependent(whole.comparison),
    }
  return evidence.comparison.versao_api === versao ? { original: BASELINE_VERSION } : null
}

type Versions = Record<string, PerformanceVersion>

/** The declared versions that have a folder to be compared. */
function runnable({ versoes }: ReportMission['mission']): Versions {
  const found = Object.entries(versoes).filter(([, version]) => version.pasta !== undefined)
  // type rationale: a loaded mission with a folder declared the whole version.
  return Object.fromEntries(found) as Versions
}

function diffOf({ loaded }: ServerSource, original: string, changed: string): string {
  const { pasta_k6: k6, segredos_k6: secrets } = loaded.mission
  const source = {
    cwd: loaded.cwd,
    dir: loaded.dir,
    mission: { versoes: runnable(loaded.mission), pasta_k6: k6, segredos_k6: secrets },
  }
  const { text, leftOut } = diffVersions(source, original, changed)
  if (!text) throw nothingToCompare(original, changed, leftOut)
  return text
}

/** A whole screen measurement saved the server diff, which must still be what the folders say. */
function changedSince(source: ServerSource, saved: string, diff: string): boolean {
  const measured = readFileSync(join(source.loaded.dir, saved), 'utf8')
  return withoutGenerated(measured).trim() !== diff.trim()
}

/** Why the declared server version cannot be told, or its change. */
function build(source: ServerSource, achado: AchadoDeTela, evidence: ScreenEvidence): ServerChange {
  const server = achado.servidor!
  const { versao } = server
  if (versao === BASELINE_VERSION || !runnable(source.loaded.mission)[versao])
    throw new Error(`"${versao}" precisa ser uma versão alterada de "versoes" na missão`)
  const measured = measuredWith(source, achado, evidence)
  if (!measured)
    throw new Error(
      `a versão "${versao}" do servidor não foi medida com esta tela: rode comparar-tela com --versao-api ${versao}, ou a tela inteira, e cite o resultado`,
    )
  if (measured.needed && server.ordem !== 'antes')
    throw new Error('a tela nova precisa do servidor novo: use "ordem": "antes"')
  const diff = diffOf(source, measured.original, versao)
  if (measured.saved && changedSince(source, measured.saved, diff))
    throw new Error(`a pasta da versão "${versao}" mudou depois da medição: meça de novo`)
  return {
    ...server,
    original: measured.original,
    diff,
    arquivo: `${SERVER_FOLDER}/${achado.id}.diff`,
  }
}

/** Server side of one screen finding; null without one or when it has a problem. */
export function serverChange(
  source: ServerSource,
  { achado, evidence }: { achado: AchadoDeTela; evidence: ScreenEvidence },
  problems: Problems,
): ServerChange | null {
  if (!achado.servidor) return null
  try {
    return build(source, achado, evidence)
  } catch (error) {
    problems.add(`${achado.id} servidor`, error instanceof Error ? error.message : String(error))
    return null
  }
}

const orders: Record<ServerChange['ordem'], string> = {
  antes: 'publique primeiro o servidor e depois a tela.',
  depois: 'publique primeiro a tela e depois o servidor.',
  qualquer: 'o servidor e a tela podem ser publicados em qualquer ordem.',
}

/** The publication order in words. */
export const publicationOrder = ({ ordem }: Pick<ServerChange, 'ordem'>): string => orders[ordem]
