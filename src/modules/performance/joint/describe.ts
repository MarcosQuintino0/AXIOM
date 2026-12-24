import type { Braco, ComparacaoConjunta } from '../../../contracts/screen-joint.js'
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

function armLine(result: ComparacaoConjunta, arm: Exclude<Braco, 'A'>): string {
  const { resumo, medida_principal: measure } = result
  const { key } = DECIDING[measure]
  const found = arm === 'B' ? resumo.so_api : arm === 'C' ? resumo.so_tela : resumo.juntas
  const direction = found.ganho >= 0 ? 'melhor' : 'pior'
  return `  ${ARM_NAMES[arm]}: ${shown(key, resumo[arm])} (${percent(found.ganho_percentual)} ${direction}, ${found.pares_favoraveis}/${result.blocos.length} blocos a favor)`
}

/** Short terminal answer; everything else is in the file. */
export function describeJoint(result: ComparacaoConjunta, file: string): string {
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
        ...(['B', 'C', 'D'] as const).map((arm) => armLine(result, arm)),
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
