import type { ParDeTela } from '../../../contracts/screen-compare.js'
import type {
  BlocoConjunto,
  Braco,
  ComparacaoConjunta,
  GanhoDoBraco,
  ResumoConjunto,
} from '../../../contracts/screen-joint.js'
import type { Arms } from '../screen/compare/measures.js'
import { DECIDING, measureLines, MEASURES } from '../screen/compare/measures.js'
import {
  type Deciding,
  judgeScreen,
  shown,
  summarizeScreenPairs,
} from '../screen/compare/verdict.js'
import { roundsOf } from './measures.js'

type Verdict = ComparacaoConjunta['veredito']
type Behaviour = ComparacaoConjunta['comportamento']

/** Share of blocks in which a difference must appear to be told. */
const CONSISTENT_SHARE = 0.8

/** The blocks seen as pairs of two arms, as the screen rules expect them. */
export const pairsOf = (
  blocks: readonly BlocoConjunto[],
  before: Braco,
  after: Braco,
): ParDeTela[] =>
  blocks.map((block) => ({
    ordem: 'original-alterada',
    original: block[before],
    alterada: block[after],
  }))

function gainOf(blocks: readonly BlocoConjunto[], arm: Braco, deciding: Deciding): GanhoDoBraco {
  const { ganho, ganho_percentual, pares_favoraveis } = summarizeScreenPairs(
    pairsOf(blocks, 'A', arm),
    deciding,
  )
  return { ganho, ganho_percentual, pares_favoraveis }
}

/** Medians of the deciding measure in the four arms and the three gains against the original. */
export function summarizeJoint(
  blocks: readonly BlocoConjunto[],
  deciding: Deciding,
): ResumoConjunto {
  const value = (arm: Braco) => summarizeScreenPairs(pairsOf(blocks, arm, arm), deciding).original
  return {
    A: value('A'),
    B: value('B'),
    C: value('C'),
    D: value('D'),
    so_api: gainOf(blocks, 'B', deciding),
    so_tela: gainOf(blocks, 'C', deciding),
    juntas: gainOf(blocks, 'D', deciding),
  }
}

/** True when going from `before` to `after` gains something a person would notice, block after block. */
function counts(
  blocks: readonly BlocoConjunto[],
  [before, after]: readonly [Braco, Braco],
  deciding: Deciding,
): boolean {
  const summary = summarizeScreenPairs(pairsOf(blocks, before, after), deciding)
  return (
    summary.ganho >= DECIDING[deciding.medida].minimum &&
    summary.pares_favoraveis >= Math.ceil(blocks.length * CONSISTENT_SHARE)
  )
}

interface Side {
  name: 'API' | 'tela'
  alone: Braco
  other: Braco
}

const SIDES: readonly Side[] = [
  { name: 'API', alone: 'B', other: 'C' },
  { name: 'tela', alone: 'C', other: 'B' },
]

/** What one side adds, alone and on top of the other one. */
function sideNote(blocks: readonly BlocoConjunto[], side: Side, deciding: Deciding): string[] {
  const alone = counts(blocks, ['A', side.alone], deciding)
  const onTop = counts(blocks, [side.other, 'D'], deciding)
  if (!alone && !onTop) return [`a mudança da ${side.name} não ajudou esta tela`]
  if (alone && !onTop)
    return [
      `com a outra mudança publicada, a da ${side.name} deixa de fazer diferença que dê para notar`,
    ]
  return []
}

/** Both together must not lose to one of them alone. */
function worseTogether(blocks: readonly BlocoConjunto[], deciding: Deciding): string[] {
  return SIDES.filter((side) => counts(blocks, ['D', side.alone], deciding)).map(
    (side) => `as duas juntas ficaram piores que só a mudança da ${side.name}`,
  )
}

/** The two gains may cover the same waiting; then adding them would promise too much. */
function overlap(resumo: ResumoConjunto, deciding: Deciding): string[] {
  const { key, minimum } = DECIDING[deciding.medida]
  const excess = resumo.so_api.ganho + resumo.so_tela.ganho - resumo.juntas.ganho
  if (excess < minimum || resumo.so_api.ganho < minimum || resumo.so_tela.ganho < minimum) return []
  return [
    `os ganhos não se somam: juntas ganham ${shown(key, resumo.juntas.ganho)}, menos que a soma das duas separadas`,
  ]
}

/** Plain statements about what each side contributed. */
export function contributionNotes(blocks: readonly BlocoConjunto[], deciding: Deciding): string[] {
  if (!blocks.length) return []
  return [
    ...SIDES.flatMap((side) => sideNote(blocks, side, deciding)),
    ...worseTogether(blocks, deciding),
    ...overlap(summarizeJoint(blocks, deciding), deciding),
  ]
}

export interface JointVerdictInput extends Deciding {
  blocos: readonly BlocoConjunto[]
  stabilityArms: Arms
  estabilidade: ComparacaoConjunta['estabilidade']
  comportamento: Behaviour
  comportamento_so_api: Behaviour
}

/**
 * Both changes together (D) must satisfy the same proof rules as a screen comparison. The notes
 * about each side come after the reasons.
 */
export function judgeJoint(input: JointVerdictInput): Verdict {
  const { blocos, stabilityArms: arms, medida, visita } = input
  const sides = { arms, original: roundsOf(blocos, 'A'), alterada: roundsOf(blocos, 'D') }
  const base = judgeScreen({
    medida,
    visita,
    pares: pairsOf(blocos, 'A', 'D'),
    estabilidade: input.estabilidade,
    medidas: {
      primeira: measureLines(sides, 'primeira'),
      retorno: measureLines(sides, 'retorno'),
    },
    comportamento: input.comportamento,
  })
  const apiAlone = input.comportamento_so_api?.reprovam.length
    ? [
        `só a mudança da API já muda o que a tela mostra ou faz (${input.comportamento_so_api.reprovam.length} ponto(s))`,
      ]
    : []
  const notes = contributionNotes(blocos, { medida, visita })
  return { situacao: base.situacao, motivos: [...base.motivos, ...apiAlone, ...notes] }
}

/** Name of the deciding measure, for people. */
export const decidingLabel = (deciding: Deciding) => MEASURES[DECIDING[deciding.medida].key]!.label
