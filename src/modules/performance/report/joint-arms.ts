/** Whole screen results with four situations, or three when the new screen needs the new API. */
import type {
  BlocoConjunto,
  Braco,
  ComparacaoConjunta,
  ComparacaoConjuntaDependente,
  ResumoConjunto,
} from '../../../contracts/screen-joint.js'
import { bracos } from '../../../contracts/screen-joint.js'

export type WholeComparison = ComparacaoConjunta | ComparacaoConjuntaDependente

/** True when there is no "only the screen" situation. */
export const isDependent = ({ formato }: Pick<WholeComparison, 'formato'>): boolean =>
  formato === 'performance-comparacao-conjunto-dependente-v1'

/** The situations that were measured. */
export const armsOf = (comparison: Pick<WholeComparison, 'formato'>): Braco[] =>
  isDependent(comparison) ? bracos.filter((arm) => arm !== 'C') : [...bracos]

/** Value of the deciding measure in a measured situation. */
export const armValue = ({ resumo }: WholeComparison, arm: Braco): number =>
  // type rationale: `arm` comes from armsOf, which never gives C for a record without it.
  (resumo as ResumoConjunto)[arm]

/** Round of a measured situation in one block. */
// type rationale: blocks of a dependent record are only asked for the arms of armsOf.
export const roundOfBlock = (block: object, arm: Braco) => (block as BlocoConjunto)[arm]

/** Time split of each kind of visit in a measured situation. */
export const splitOfArm = ({ divisao }: WholeComparison, arm: Braco) =>
  // type rationale: the time split has one entry for each measured arm.
  (divisao as ComparacaoConjunta['divisao'])[arm]
