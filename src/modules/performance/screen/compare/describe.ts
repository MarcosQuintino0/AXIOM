import type { ComparacaoDeTela, LinhaDeMedida } from '../../../../contracts/screen-compare.js'
import type { TipoDeVisita } from '../../../../contracts/screen-measure.js'
import { DECIDING, type MeasureKey, MEASURES } from './measures.js'
import { shown } from './verdict.js'

const MAX_LINES = 20
const TABLE: readonly MeasureKey[] = [
  'dados_prontos_ms',
  'conteudo_principal_ms',
  'tela_travada_ms',
  'tela_pulando',
  'bytes_total',
  'requisicoes',
]

const value = (key: MeasureKey, number: number | null) =>
  number === null ? '?' : shown(key, number)

function cell(key: MeasureKey, line: LinhaDeMedida | undefined, decides: boolean): string {
  if (!line) return ''
  const unsure = !decides && !line.confirmada && line.original !== line.alterada
  return `${MEASURES[key]!.label} ${value(key, line.original)} -> ${value(key, line.alterada)}${unsure ? ' (sem mudança confirmada)' : ''}`
}

function kindLine(result: ComparacaoDeTela, kind: TipoDeVisita): string {
  const chosen = DECIDING[result.medida_principal].key
  const cells = TABLE.map((key) =>
    cell(key, result.medidas[kind][key], kind === result.visita_principal && key === chosen),
  )
  return `${kind === 'primeira' ? 'Primeira visita' : 'Retorno'}: ${cells.join('; ')}.`
}

function behaviourLine({ comportamento }: ComparacaoDeTela): string {
  if (!comportamento) return 'Comportamento: não comparado.'
  const complete = comportamento.roteiro_completo ? '' : ' Roteiro sem "conferir" ou "estados".'
  const noData = comportamento.sem_chamadas_de_dados
    ? ' Tela sem chamadas de dados: "estados" não é exigido.'
    : ''
  const pictures = comportamento.imagens.length
    ? ` ${comportamento.imagens.length} print(s) diferentes para olhar.`
    : ''
  return `Comportamento: ${comportamento.situacoes.length} situação(ões), ${comportamento.reprovam.length} diferença(s) que reprovam.${complete}${noData}${pictures}`
}

/** Plain terminal summary, at most 20 lines. */
export function describeComparison(result: ComparacaoDeTela, file: string): string {
  const { resumo, veredito, pares, estabilidade, ambiente } = result
  const { key } = DECIDING[result.medida_principal]
  const measured = pares.length
    ? [
        `Decide: ${MEASURES[key]!.label} (${result.visita_principal}) ${shown(key, resumo.original)} -> ${shown(key, resumo.alterada)}, ganho ${resumo.ganho_percentual}%, ${resumo.pares_favoraveis}/${pares.length} pares a favor; a original oscila ${estabilidade.diferenca_percentual}%.`,
        kindLine(result, 'primeira'),
        kindLine(result, 'retorno'),
      ]
    : []
  return [
    `Comparação ${result.id} (${result.nome}): ${veredito.situacao.toUpperCase()}`,
    ...veredito.motivos.slice(0, 5).map((reason) => '- ' + reason),
    ...measured,
    behaviourLine(result),
    ...(ambiente.avisos ? ['Atenção: ' + ambiente.avisos] : []),
    `Mudança medida: ${result.mudanca.arquivo}`,
    'Tudo em: ' + file,
  ]
    .slice(0, MAX_LINES)
    .join('\n')
}
