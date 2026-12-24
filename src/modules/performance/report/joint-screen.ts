/**
 * A proven whole screen measurement as the only evidence of a screen finding with a server change:
 * the original (A) against both changes (D), which is what the ticket delivers.
 */
import type { ComparacaoDeTela, ParDeTela } from '../../../contracts/screen-compare.js'
import type { TipoDeVisita, VisitaMedida } from '../../../contracts/screen-measure.js'
import { JOINT_FOLDER } from '../joint/prepare.js'
import { type Arms, measureLines } from '../screen/compare/measures.js'
import { summarizeScreenPairs } from '../screen/compare/verdict.js'
import { insideFile } from './files.js'
import { loadChange } from './integrity.js'
import { roundOfBlock, splitOfArm } from './joint-arms.js'
import { type JointContext, type JointEvidence, loadJointEvidence } from './joint-evidence.js'
import { callCounts } from './screen-calls.js'
import {
  hasScreenComparison,
  loadScreenEvidence,
  type ScreenContext,
  type ScreenEvidence,
} from './screen-evidence.js'

const pairs = ({ comparison }: JointEvidence): ParDeTela[] =>
  comparison.blocos.map((block) => ({
    ordem:
      block.ordem.indexOf('A') < block.ordem.indexOf('D')
        ? 'original-alterada'
        : 'alterada-original',
    original: roundOfBlock(block, 'A'),
    alterada: roundOfBlock(block, 'D'),
  }))

function asComparison(found: JointEvidence, arms: Arms): ComparacaoDeTela {
  const { comparison } = found
  const pares = pairs(found)
  const sides = {
    arms,
    original: pares.map((pair) => pair.original),
    alterada: pares.map((pair) => pair.alterada),
  }
  const deciding = { medida: comparison.medida_principal, visita: comparison.visita_principal }
  return {
    formato: 'performance-comparacao-tela-v1',
    id: comparison.id,
    nome: comparison.nome,
    caminho: comparison.caminho,
    perfil: comparison.perfil,
    original: comparison.versoes.tela.original,
    alterada: comparison.versoes.tela.alterada,
    versao_api: comparison.versoes.api.alterada,
    ...{ medida_principal: deciding.medida, visita_principal: deciding.visita },
    estabilidade: comparison.estabilidade,
    pares,
    resumo: summarizeScreenPairs(pares, deciding),
    medidas: {
      primeira: measureLines(sides, 'primeira'),
      retorno: measureLines(sides, 'retorno'),
    },
    comportamento: comparison.comportamento,
    mudanca: comparison.mudancas.tela,
    veredito: comparison.veredito,
    ambiente: comparison.ambiente,
  }
}

const visitsOfArm = ({ comparison, visits }: JointEvidence, arm: 'A' | 'D'): VisitaMedida[] =>
  comparison.blocos.flatMap((_, index) => visits.get(`par-${index + 1}-${arm}`) ?? [])

async function asScreenEvidence(
  context: ScreenContext,
  found: JointEvidence,
): Promise<ScreenEvidence> {
  const { comparison, stability } = found
  const integrity = {
    folder: context.folder,
    erroMaximoPercentual: 0,
    problems: context.problems,
  }
  const change = { id: comparison.id, mudanca: comparison.mudancas.tela }
  const split = (arm: 'A' | 'D') =>
    // type rationale: A and D are measured in every record, one split per kind of visit.
    splitOfArm(comparison, arm) as Record<
      TipoDeVisita,
      ScreenEvidence['split']['original']['retorno']
    >
  return {
    comparison: asComparison(found, stability),
    diff: (await loadChange(integrity, change, `${JOINT_FOLDER}/${comparison.id}.json`)) ?? '',
    split: { original: split('A'), alterada: split('D') },
    calls: {
      original: callCounts(visitsOfArm(found, 'A')),
      alterada: callCounts(visitsOfArm(found, 'D')),
    },
    rotas: comparison.rotas_para_nova_carga,
  }
}

/**
 * The evidence of one screen finding: its screen comparison or, when it has a server change and
 * cites a whole screen measurement instead, that measurement.
 */
export async function findingEvidence(
  contexts: { screen: ScreenContext; joint: JointContext },
  { comparacao, servidor }: { comparacao: string; servidor?: unknown },
): Promise<ScreenEvidence | null> {
  const { screen, joint } = contexts
  const whole =
    servidor !== undefined &&
    !(await hasScreenComparison(screen.folder, comparacao)) &&
    (await insideFile(screen.folder, `${JOINT_FOLDER}/${comparacao}.json`)) !== null
  if (!whole) return loadScreenEvidence(screen, comparacao)
  const found = await loadJointEvidence(joint, comparacao)
  return found && asScreenEvidence(screen, found)
}
