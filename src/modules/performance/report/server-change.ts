/** The backend side of a screen correction, taken from the versions of the mission. */
import type { AchadoDeTela, MudancaNoServidor } from '../../../contracts/screen-finding.js'
import { JOINT_FOLDER } from '../joint/prepare.js'
import { loadChange } from './integrity.js'
import { isDependent, type WholeComparison } from './joint-arms.js'
import { type JointContext, loadJointEvidence } from './joint-evidence.js'
import type { LoadedWhole } from './joint-model.js'
import type { ReportMission } from './mission.js'
import { hasScreenComparison, type ScreenEvidence } from './screen-evidence.js'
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
  problems: Problems
}

/** What the report needs to tell the server side of the screen findings. */
export const serverSource = (loaded: ReportMission, problems: Problems): ServerSource => ({
  loaded,
  problems,
})

const wholeContext = ({ loaded, problems }: ServerSource): JointContext => ({
  folder: loaded.dir,
  screens: new Set(Object.keys(loaded.mission.frontend?.versoes ?? {})),
  apis: new Set(Object.keys(loaded.mission.versoes)),
  problems,
})

interface Asked {
  achado: AchadoDeTela
  evidence: ScreenEvidence
  /** Whole screen measurements cited in `telas_inteiras`. */
  wholes: readonly LoadedWhole[]
}

/** The whole screen measurements that tested this screen change with this server version. */
async function measurementsOf(
  source: ServerSource,
  { achado, evidence, wholes }: Asked,
): Promise<WholeComparison[]> {
  const cited = wholes
    .filter(({ entrada }) => entrada.tela === achado.id)
    .map(({ comparison }) => comparison)
  // The finding may cite the whole screen measurement as its only evidence.
  if (!(await hasScreenComparison(source.loaded.dir, achado.comparacao))) {
    const own = await loadJointEvidence(wholeContext(source), achado.comparacao)
    if (own) cited.push(own.comparison)
  }
  return cited.filter(
    ({ versoes }) =>
      versoes.api.alterada === achado.servidor!.versao &&
      versoes.tela.alterada === evidence.comparison.alterada,
  )
}

const clean = (behaviour: WholeComparison['comportamento']) =>
  behaviour !== null && behaviour.leitura_confiavel && behaviour.reprovam.length === 0

function proven(found: readonly WholeComparison[], versao: string): WholeComparison {
  if (!found.length)
    throw new Error(
      `a mudança do servidor não foi provada com esta tela: rode comparar-conjunto com a versão "${versao}" e cite o resultado em "comparacao" ou em "telas_inteiras"`,
    )
  const good = found.find(
    (item) =>
      item.veredito.situacao === 'comprovado' &&
      clean(item.comportamento) &&
      clean(item.comportamento_so_api),
  )
  if (!good)
    throw new Error(
      `a medição conjunta da versão "${versao}" não está comprovada, ou reprovou o comportamento (com as duas mudanças ou só com o servidor): o servidor não vai no chamado`,
    )
  return good
}

/** Publishing the screen first needs a proof of the new screen on the current server. */
function checkOrder(whole: WholeComparison, { achado, evidence }: Asked): void {
  if (achado.servidor!.ordem === 'antes') return
  if (isDependent(whole))
    throw new Error('a tela nova precisa do servidor novo: use "ordem": "antes"')
  const { versao_api: used } = evidence.comparison
  if (used !== null && used !== whole.versoes.api.original)
    throw new Error(
      'para publicar a tela antes do servidor, prove a tela nova com o servidor atual (comparar-tela); ou use "ordem": "antes"',
    )
}

/** The diff saved while measuring, never one read again from the folder. */
async function savedDiff(source: ServerSource, whole: WholeComparison): Promise<string> {
  const context = {
    folder: source.loaded.dir,
    erroMaximoPercentual: 0,
    problems: source.problems,
  }
  const change = { id: whole.id, mudanca: whole.mudancas.api }
  const diff = await loadChange(context, change, `${JOINT_FOLDER}/${whole.id}.json`)
  if (!diff) throw new Error('a medição conjunta não tem o diff do servidor: meça de novo')
  return diff
}

async function build(source: ServerSource, asked: Asked): Promise<ServerChange> {
  const server = asked.achado.servidor!
  const whole = proven(await measurementsOf(source, asked), server.versao)
  checkOrder(whole, asked)
  return {
    ...server,
    original: whole.versoes.api.original,
    diff: await savedDiff(source, whole),
    arquivo: `${SERVER_FOLDER}/${asked.achado.id}.diff`,
  }
}

/** Server side of one screen finding; null without one or when it has a problem. */
export async function serverChange(
  source: ServerSource,
  asked: Asked,
): Promise<ServerChange | null> {
  if (!asked.achado.servidor) return null
  try {
    return await build(source, asked)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    source.problems.add(`${asked.achado.id} servidor`, reason)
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
