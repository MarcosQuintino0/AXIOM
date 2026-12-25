import type { TelaInteira } from '../../../contracts/screen-finding.js'
import { contributionNotes } from '../joint/verdict.js'
import { isDependent, type WholeComparison } from './joint-arms.js'
import { type JointContext, loadJointEvidence } from './joint-evidence.js'
import type { ReportFinding } from './model.js'
import type { ScreenFinding } from './screen-model.js'
import type { Problems } from './shape.js'

const DEPENDENT_NOTE =
  'a tela nova precisa da API nova: publique as duas partes juntas ou a API antes'

export interface LoadedWhole {
  entrada: TelaInteira
  comparison: WholeComparison
}

/** A whole screen measurement with the findings of both sides. */
export interface WholeScreen extends LoadedWhole {
  /** What each side contributed, in plain words. */
  notas: string[]
  tela: ScreenFinding
  api: ReportFinding | null
}

/** Read and check every cited measurement. */
export async function loadWholeScreens(
  context: JointContext,
  entries: readonly TelaInteira[],
): Promise<LoadedWhole[]> {
  const found: LoadedWhole[] = []
  for (const entrada of entries) {
    const evidence = await loadJointEvidence(context, entrada.comparacao)
    if (evidence) found.push({ entrada, comparison: evidence.comparison })
  }
  return found
}

/** Routes each screen finding must test again because of its whole screen measurement. */
export const demandedRoutes = (loaded: readonly LoadedWhole[]): Map<string, string[]> =>
  new Map(
    loaded
      .filter((item) => item.comparison.api_precisa_de_nova_carga)
      .map((item) => [item.entrada.tela, item.comparison.rotas_para_nova_carga]),
  )

function samePair(
  left: { original: string; alterada: string },
  right: { original: string; alterada: string },
) {
  return left.original === right.original && left.alterada === right.alterada
}

function apiSide(
  item: LoadedWhole,
  achados: readonly ReportFinding[],
  problems: Problems,
): ReportFinding | null {
  const { api: id } = item.entrada
  if (!id) return null
  const found = achados.find((finding) => finding.achado.id === id)
  if (!found?.comparacao) {
    problems.add('telas_inteiras', `"${id}" não é um achado de API com comparação`)
    return null
  }
  if (!samePair(found.comparacao, item.comparison.versoes.api))
    problems.add('telas_inteiras', `"${id}" mediu outras versões da API que a tela inteira`)
  return found
}

function join(
  item: LoadedWhole,
  sides: { telas: readonly ScreenFinding[]; achados: readonly ReportFinding[] },
  problems: Problems,
): WholeScreen[] {
  const tela = sides.telas.find((finding) => finding.achado.id === item.entrada.tela)
  if (!tela) {
    problems.add('telas_inteiras', `"${item.entrada.tela}" não é um achado de tela`)
    return []
  }
  const measured = tela.evidence.comparison
  if (
    !samePair(measured, item.comparison.versoes.tela) ||
    measured.caminho !== item.comparison.caminho
  )
    problems.add('telas_inteiras', `"${item.entrada.tela}" mediu outra tela ou outras versões`)
  const { visita_principal: visita, medida_principal: medida, blocos } = item.comparison
  return [
    {
      ...item,
      tela,
      api: apiSide(item, sides.achados, problems),
      notas: isDependent(item.comparison)
        ? [DEPENDENT_NOTE]
        : contributionNotes(blocos, { visita, medida }),
    },
  ]
}

/** Connect each measurement to the findings it names; a name that does not fit is a problem. */
export function joinFindings(
  loaded: readonly LoadedWhole[],
  sides: { telas: readonly ScreenFinding[]; achados: readonly ReportFinding[] },
  problems: Problems,
): WholeScreen[] {
  return loaded.flatMap((item) => join(item, sides, problems))
}
