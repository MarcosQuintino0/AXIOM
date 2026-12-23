import type { Achado, Comparacao, Evidencia } from '../../../contracts/performance.js'
import type { Attachment } from './attachments.js'
import { list, queriesTable, responses, table } from './blocks.js'
import type { Capture } from './capture.js'
import { pairsChart } from './charts.js'
import { esc, num } from './format.js'
import type { ReportFinding, ReportModel } from './model.js'
import { typicalPair } from './numbers.js'

interface Item {
  nome: string
  mostra: string
  corpo: string
  /** Content of a long evidence that may continue on the next page. */
  depois?: string
}

export interface TicketEvidence {
  /** "[E3]" for an agent evidence ID. */
  reference: (id: string) => string
  /** Index, chart, prints and logs, read before the suggestion. */
  main: string
  /** The other evidences, at the end of the ticket. */
  details: string
}

/** Chart with prints, and logs. */
const mainItems = 2

function source(evidence: Evidencia, attachment: Attachment | undefined): string {
  if (evidence.tipo === 'codigo')
    return `<p><code>${esc(evidence.arquivo)}:${evidence.linha}</code></p><pre><code>${esc(evidence.trecho)}</code></pre>`
  if (evidence.tipo === 'busca') {
    const hits = evidence.ocorrencias.length
      ? list(evidence.ocorrencias)
      : '<p>Nenhuma ocorrência.</p>'
    return `<p>Busca por <code>${esc(evidence.texto)}</code> nas fontes (repetida pelo relatório):</p>${hits}`
  }
  const name = `<p><code>${esc(evidence.arquivo)}</code></p>`
  if (/^comparacoes\/[^/]+\.json$/.test(evidence.arquivo))
    return `${name}<p>É o arquivo com todos os dados da comparação. As partes que importam estão em E1 a E4.</p>`
  if (attachment?.tipo === 'imagem')
    return `${name}<figure><img src="${attachment.dados}" alt="${esc(evidence.mostra)}"></figure>`
  if (attachment?.tipo === 'texto')
    return `${name}<pre><code>${esc(attachment.trecho)}</code></pre>`
  return name
}

function print(capture: Capture | undefined, kind: string): string {
  if (!capture) return ''
  return `<figure><img src="${capture.dataUri}" alt="Captura da execução registrada, ${kind}"><figcaption>${kind}: captura da execução registrada, arquivo chamados/${esc(capture.file)}.</figcaption></figure>`
}

function measuredItems(
  model: ReportModel,
  comparison: Comparacao,
  captures: ReadonlyMap<string, Capture>,
): Item[] {
  const index = typicalPair(comparison)
  const pair = comparison.pares[index]
  if (!pair) return []
  const chosen = `par ${index + 1}, o do ganho intermediário entre ${num(comparison.pares.length)} pares`
  const log = (kind: string, file: string) =>
    `<div class="bloco"><p>${kind} · <code>${esc(file)}</code></p><pre><code>${esc(model.logs.get(file) ?? '')}</code></pre></div>`
  return [
    {
      nome: 'Gráfico e prints de antes e depois',
      mostra: 'Se o ganho se repetiu em todos os pares',
      corpo: pairsChart(comparison),
      depois: `<p>Prints do ${chosen}:</p>${print(captures.get(pair.original.log), 'Antes')}${print(captures.get(pair.alterada.log), 'Depois')}`,
    },
    {
      nome: 'Logs do k6 de antes e depois',
      mostra: 'De onde vieram os números',
      corpo: `<p>Linhas copiadas do ${chosen}.</p>${log('Antes', pair.original.log)}${log('Depois', pair.alterada.log)}`,
    },
    {
      nome: 'Consultas ao banco',
      mostra: 'O que o banco fez em cada versão',
      corpo: queriesTable(comparison, 'papel'),
    },
    {
      nome: 'Comparação das respostas',
      mostra: 'Se o resultado para o usuário mudou',
      corpo: responses(comparison),
    },
  ]
}

function agentItem(achado: Achado, finding: ReportFinding, evidence: Evidencia): Item {
  const kinds = { codigo: 'Código', busca: 'Busca no código', arquivo: 'Arquivo de evidência' }
  return {
    nome: kinds[evidence.tipo],
    mostra: evidence.mostra,
    corpo: source(evidence, finding.anexos.get(evidence.id)),
  }
}

/** Number every evidence of a ticket and render them in that order. */
export function ticketEvidence(
  model: ReportModel,
  finding: ReportFinding,
  comparison: Comparacao,
  captures: ReadonlyMap<string, Capture>,
): TicketEvidence {
  const { achado } = finding
  const items = measuredItems(model, comparison, captures)
  const numbers = new Map(
    achado.evidencias.map((item, index) => [item.id, items.length + index + 1]),
  )
  items.push(...achado.evidencias.map((item) => agentItem(achado, finding, item)))
  const rows = items.map((item, index) => [`E${index + 1}`, esc(item.nome), esc(item.mostra)])
  // The diff is printed once, in the suggestion; here it only gets its number.
  if (finding.diff)
    rows.push([`E${items.length + 1}`, 'Diff', 'A mudança sugerida, em "Sugestão de solução"'])
  const details = items.map((item, index) => {
    const head = `<h3>E${index + 1} · ${esc(item.nome)}</h3><p class="suave">${esc(item.mostra)}</p>`
    if (!item.depois) return `<div class="evidencia">${head}${item.corpo}</div>`
    return `<div class="evidencia longa"><div class="junto">${head}${item.corpo}</div>${item.depois}</div>`
  })
  return {
    reference: (id) => `[E${numbers.get(id) ?? '?'}]`,
    main: `${table(['ID', 'Evidência', 'O que mostra'], rows)}<p class="suave">O gráfico, os prints e os logs vêm a seguir. As demais evidências estão no fim do chamado.</p>${details.slice(0, mainItems).join('\n')}`,
    details: details.slice(mainItems).join('\n'),
  }
}
