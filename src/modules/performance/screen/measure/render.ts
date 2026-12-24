import type {
  DivisaoDoTempo,
  MedidaDeTela,
  MedidasDeVisita,
} from '../../../../contracts/screen-measure.js'
import { kb, type Lead, MAX_LEADS } from './causes.js'

/** A time with its unit, or that it was not measured. */
export const ms = (value: number | null) =>
  value === null ? 'não medido' : `${value.toLocaleString('pt-BR')} ms`

/** The layout shift score, or that it was not measured. */
export const shift = (value: number | null) =>
  value === null ? 'não medido' : value.toLocaleString('pt-BR', { maximumFractionDigits: 3 })

/** The four parts of the time until the data, in words. */
export function splitLine(split: DivisaoDoTempo | null): string {
  if (!split) return 'divisão do tempo não disponível'
  return `${ms(split.total_ms)} = ${ms(split.esperando_servidor_ms)} esperando o servidor + ${ms(split.executando_e_desenhando_ms)} executando e desenhando a tela + ${ms(split.baixando_arquivos_ms)} baixando arquivos + ${ms(split.outro_ms)} outro`
}

/** The causes file: short, ordered by estimated gain, and only leads. */
export function renderCauses(
  record: MedidaDeTela,
  leads: readonly Lead[],
  mapped: boolean,
): string {
  const lines = [
    `# Pistas: ${record.nome} (${record.perfil})`,
    '',
    'São pistas, não achados: confirme no código antes de mexer. Ordem pelo ganho estimado.',
    ...(mapped
      ? []
      : ['A tela não publica mapa de código: as pistas apontam o arquivo publicado, não o fonte.']),
    '',
    `Primeira visita até os dados: ${splitLine(record.divisao_mediana.primeira)}.`,
    `Retorno até os dados: ${splitLine(record.divisao_mediana.retorno)}.`,
    'Quando há sobreposição, o tempo conta uma vez, nesta ordem: servidor, tela, arquivos.',
    '',
    ...(leads.length
      ? leads.slice(0, MAX_LEADS).map((lead, index) => `${index + 1}. ${lead.text}`)
      : ['Nenhuma pista encontrada.']),
    ...(leads.length > MAX_LEADS ? [`Há mais ${leads.length - MAX_LEADS} pistas menores.`] : []),
  ]
  return lines.join('\n') + '\n'
}

const line = (label: string, medidas: MedidasDeVisita) =>
  `${label}: dados prontos ${ms(medidas.dados_prontos_ms)}; conteúdo principal ${ms(medidas.conteudo_principal_ms)}; primeira pintura ${ms(medidas.primeira_pintura_ms)}; tela travada ${ms(medidas.tela_travada_ms)}; tela pulando (pior visita) ${shift(medidas.tela_pulando)}; ${medidas.requisicoes} pedidos, ${kb(medidas.bytes.total)}.`

/** Plain terminal summary, at most 25 lines. */
export function describeMeasure(
  record: MedidaDeTela,
  leads: readonly Lead[],
  folder: string,
): string {
  const backend = record.versao_api ? `, backend "${record.versao_api}"` : ''
  const calls = record.mapa.chamadas.filter((call) => call.tipo === 'dados')
  return [
    `Tela ${record.id} (${record.nome}): versão "${record.versao}"${backend}, perfil ${record.perfil}, ${record.visitas.length / 2} visita(s) de cada tipo.`,
    line('Primeira visita', record.mediana.primeira),
    line('Retorno', record.mediana.retorno),
    `Até os dados (primeira visita): ${splitLine(record.divisao_mediana.primeira)}.`,
    `Chamadas de dados: ${calls.length}, no máximo ${record.mapa.simultaneas_no_maximo} ao mesmo tempo.`,
    ...leads.slice(0, 5).map((lead, index) => `Pista ${index + 1}: ${lead.text}`),
    ...record.avisos.slice(0, 3).map((warning) => 'Atenção: ' + warning),
    ...(record.bloqueadas.length
      ? ['Bloqueadas no navegador: ' + record.bloqueadas.slice(0, 5).join('; ')]
      : []),
    'Detalhes e todas as pistas em: ' + folder,
  ].join('\n')
}
