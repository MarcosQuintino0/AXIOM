import type { Comparacao } from '../../../contracts/performance.js'
import { table } from './blocks.js'
import { esc } from './format.js'

const labels: Record<string, string> = {
  sistema: 'Sistema',
  processador: 'Processador',
  memoria_gb: 'Memória (GB)',
  k6: 'k6',
  campos_ignorados: 'Campos ignorados na comparação das respostas',
  campos_ignorados_em_tentativas_anteriores:
    'Campos ignorados em tentativas anteriores desta comparação',
  chamadas_retiradas_da_comparacao: 'Chamadas retiradas da comparação em outra tentativa',
  consultas_medidas_em: 'Consultas detalhadas medidas em',
}

const before = 'consultas_por_requisicao_original'
const after = 'consultas_por_requisicao_alterada'

/** Environment of the measurement in plain words, without the per-request counts. */
export function environmentFacts(ambiente: Comparacao['ambiente']): string[] {
  return Object.entries(ambiente)
    .filter(([name]) => name !== before && name !== after)
    .map(([name, value]) => `${labels[name] ?? name.replaceAll('_', ' ')}: ${value}`)
}

/** "GET /a: 13; GET /b: 103" becomes request and count. */
function counts(text: string | undefined): [string, string][] {
  return (text ?? '').split('; ').flatMap((item): [string, string][] => {
    const cut = item.lastIndexOf(': ')
    return cut < 0 ? [] : [[item.slice(0, cut), item.slice(cut + 2)]]
  })
}

/** How the number of queries behaves in each request, before and after. */
export function queryGrowth(ambiente: Comparacao['ambiente']): string {
  const original = counts(ambiente[before])
  const changed = counts(ambiente[after])
  if (!original.length || original.length !== changed.length) return ''
  const rows = original.map(([request, total], index) => [
    `<code>${esc(request)}</code>`,
    esc(total),
    esc(changed[index]?.[1] ?? ''),
  ])
  return `<h3>Consultas em cada chamada</h3>${table(['Chamada', 'Antes', 'Depois'], rows, [1, 2])}`
}
