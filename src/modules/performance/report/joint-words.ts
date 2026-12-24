import type { ComparacaoConjunta } from '../../../contracts/screen-joint.js'
import { ARM_NAMES } from '../joint/describe.js'
import { DECIDING } from '../screen/compare/measures.js'
import { num } from './format.js'
import { armsOf, armValue, type WholeComparison } from './joint-arms.js'
import type { WholeScreen } from './joint-model.js'
import { duration } from './screen-words.js'
import { statusNames } from './words.js'

/** A value of the deciding measure, as people read it. */
export function valueText({ medida_principal: measure }: WholeComparison, value: number): string {
  return DECIDING[measure].key === 'tela_pulando' ? num(value) : duration(value)
}

const opening: Record<ComparacaoConjunta['medida_principal'], (value: string) => string> = {
  'dados-prontos': (value) => `a tela abre em ${value}`,
  'conteudo-principal': (value) => `o conteúdo principal aparece em ${value}`,
  'tela-travada': (value) => `a tela fica travada por ${value}`,
  'tela-pulando': (value) => `o quanto a tela pula fica em ${value}`,
}

/** "a tela abre em 2,4 s em vez de 4,6 s", with both changes. */
export function togetherText(comparison: WholeComparison): string {
  const { resumo, medida_principal: measure } = comparison
  return `${opening[measure](valueText(comparison, resumo.D))} em vez de ${valueText(comparison, resumo.A)}`
}

const proven = ({ comparison }: WholeScreen) => comparison.veredito.situacao === 'comprovado'

/**
 * The sentence a ticket of one side says about publishing it with the other one; only when the
 * measurement of both together is proven and the other side has a ticket.
 */
export function jointSentences(wholes: readonly WholeScreen[], id: string): string[] {
  return wholes.filter(proven).flatMap(({ comparison, tela, api }) => {
    const other = tela.achado.id === id ? api : api?.achado.id === id ? tela : null
    if (!other?.chamado) return []
    const value = valueText(comparison, comparison.resumo.D)
    return [
      `Com o chamado ${other.achado.id} publicado junto, ${opening[comparison.medida_principal](value)}.`,
    ]
  })
}

/** "## Tela inteira" of the summary; empty without a measurement of both sides. */
export function jointSection(wholes: readonly WholeScreen[] = []): string[] {
  if (!wholes.length) return []
  const lines = wholes.map(({ comparison, tela, notas }) => {
    const state = statusNames[comparison.veredito.situacao]
    const told = armsOf(comparison).map((arm) => {
      const name = arm === 'A' ? 'Hoje' : ARM_NAMES[arm]
      return `${name} ${valueText(comparison, armValue(comparison, arm))}`
    })
    const numbers = comparison.blocos.length ? ` ${told.join(', ')}.` : ''
    return `- **${tela.achado.tela}** · ${state}.${numbers}${notas.map((note) => ` Atenção: ${note}.`).join('')}`
  })
  return ['', '## Tela inteira', '', ...lines]
}

/** Whole screen part of the structured result. */
export function jointResultData(wholes: readonly WholeScreen[] = []) {
  if (!wholes.length) return {}
  return {
    telas_inteiras: wholes.map(({ entrada, comparison, notas }) => ({
      ...entrada,
      veredito: comparison.veredito,
      medida_principal: comparison.medida_principal,
      resumo: comparison.resumo,
      api_precisa_de_nova_carga: comparison.api_precisa_de_nova_carga,
      rotas_para_nova_carga: comparison.rotas_para_nova_carga,
      notas,
    })),
  }
}
