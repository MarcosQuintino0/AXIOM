import type {
  Braco,
  ComparacaoConjunta,
  ComparacaoConjuntaDependente,
} from '../../../contracts/screen-joint.js'
import { DECIDING, MEASURES } from '../screen/compare/measures.js'
import { shown } from '../screen/compare/verdict.js'

export const ARM_NAMES: Record<Braco, string> = {
  A: 'hoje',
  B: 'só a API',
  C: 'só a tela',
  D: 'as duas',
}

const percent = (value: number) =>
  value.toLocaleString('pt-BR', { maximumFractionDigits: 1, signDisplay: 'never' }) + '%'

type Result = ComparacaoConjunta | ComparacaoConjuntaDependente

/** The arms measured besides today, with their median and gain. */
function arms({ resumo }: Result) {
  const screen =
    'so_tela' in resumo ? [{ arm: 'C' as const, value: resumo.C, found: resumo.so_tela }] : []
  return [
    { arm: 'B' as const, value: resumo.B, found: resumo.so_api },
    ...screen,
    { arm: 'D' as const, value: resumo.D, found: resumo.juntas },
  ]
}

function armLine(result: Result, { arm, value, found }: ReturnType<typeof arms>[number]): string {
  const { key } = DECIDING[result.medida_principal]
  const direction = found.ganho >= 0 ? 'melhor' : 'pior'
  return `  ${ARM_NAMES[arm]}: ${shown(key, value)} (${percent(found.ganho_percentual)} ${direction}, ${found.pares_favoraveis}/${result.blocos.length} blocos a favor)`
}

/** Short terminal answer; everything else is in the file. */
export function describeJoint(result: Result, file: string): string {
  const { resumo, veredito, medida_principal: measure } = result
  const { key } = DECIDING[measure]
  const load = result.api_precisa_de_nova_carga
    ? [
        `Atenção: ${result.motivo_da_nova_carga}. Antes do chamado, compare a API (k6) em: ${result.rotas_para_nova_carga.join(', ')}.`,
      ]
    : []
  const numbers = result.blocos.length
    ? [
        `${MEASURES[key]!.label}, hoje: ${shown(key, resumo.A)}`,
        ...arms(result).map((found) => armLine(result, found)),
      ]
    : []
  return [
    `Comparação conjunta ${result.id}: ${veredito.situacao.toUpperCase()} (as duas juntas)`,
    ...numbers,
    ...veredito.motivos.slice(0, 6).map((reason) => '- ' + reason),
    ...load,
    'Arquivo: ' + file,
  ].join('\n')
}
