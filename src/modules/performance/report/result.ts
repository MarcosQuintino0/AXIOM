import type { Comparacao } from '../../../contracts/performance.js'
import { jointResultData } from './joint-words.js'
import type { ReportFinding, ReportModel } from './model.js'
import { across, firstCallCounts, measurePair, queryCounts } from './numbers.js'
import { otherRows } from './others.js'
import { screenResultData } from './screen-summary.js'
import { screenSlots } from './screens.js'
import { conclusion } from './words.js'

function measurements(comparison: Comparacao) {
  const p99 = measurePair(comparison, 'p99')
  const p95 = measurePair(comparison, 'p95')
  const errors = across(comparison, 'erros_percentual')
  const queries = queryCounts(comparison)
  const same = comparison.equivalencia
  return {
    id: comparison.id,
    teste: comparison.teste,
    original: comparison.original,
    alterada: comparison.alterada,
    pares: comparison.pares.length,
    paresFavoraveis: comparison.resumo.pares_favoraveis,
    medidaPrincipal: comparison.medida_principal,
    p99AntesMs: p99.before,
    p99DepoisMs: p99.after,
    p95AntesMs: p95.before,
    p95DepoisMs: p95.after,
    ganhoPercentual: comparison.resumo.ganho_percentual,
    ganhoMs: comparison.resumo.ganho_ms,
    errosAntesPercentual: errors.before,
    errosDepoisPercentual: errors.after,
    queriesAntes: queries?.before ?? null,
    queriesDepois: queries?.after ?? null,
    queriesNaPrimeiraChamada: firstCallCounts(comparison),
    respostasIguais: same ? same.iguais === same.comparadas : null,
    respostasComparadas: same?.comparadas ?? null,
    motivosDoVeredito: comparison.veredito.motivos,
    ambiente: comparison.ambiente,
  }
}

function screens(finding: ReportFinding) {
  return screenSlots.flatMap((slot) => {
    const screen = finding.telas[slot]?.tela
    if (!screen) return []
    const { id, nome, ambiente, mediana_ms: medianaMs, visitas } = screen
    return [{ momento: slot, id, nome, ambiente, medianaMs, visitas: visitas.length }]
  })
}

function entry(finding: ReportFinding) {
  const { achado, comparacao } = finding
  return {
    achado: achado.id,
    titulo: achado.titulo,
    api: achado.api,
    ...(achado.nome ? { nome: achado.nome } : {}),
    prioridade: achado.prioridade,
    situacao: finding.situacao,
    causa: achado.causa,
    comparacao: comparacao ? measurements(comparacao) : null,
    riscos: achado.riscos.map((risk) => ({ ...risk, avaliacaoDoDev: 'pendente' })),
    evidencias: achado.evidencias,
    naoVerificado: achado.nao_verificado,
    telas: screens(finding),
    chamado: finding.chamado ? `chamados/${achado.id}.md` : null,
  }
}

/** The structured result, built from the same data as the dashboard and the tickets. */
export function buildResult(model: ReportModel) {
  return {
    formato: 'performance-v1',
    produto: model.produto,
    conclusao: conclusion(model),
    achados: model.achados.map(entry),
    sem_recomendacao: model.sem_recomendacao,
    conjunto: model.conjunto ? measurements(model.conjunto) : null,
    outras_comparacoes: otherRows(model.outras),
    limites: model.limites,
    ...(model.telas ? screenResultData(model.telas) : {}),
    ...jointResultData(model.conjuntos),
  }
}
