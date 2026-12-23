import type { Comparacao, Consulta, Evidencia } from '../../../contracts/performance.js'
import type { Attachment } from './attachments.js'
import { ms, num, percent } from './format.js'
import type { ReportFinding } from './model.js'
import {
  type Block,
  bullets,
  code,
  grid,
  note,
  paragraph,
  see,
  type Span,
  title,
} from './ticket-blocks.js'
import { describeSql } from './ticket-sql.js'

export interface Proof {
  /** Evidence ID of the agent, or the key of a measured proof. */
  chave: string
  titulo: string
  blocos: Block[]
}

/** Heading of the solution section that shows the code of the cause. */
export const todayHeading = 'Como funciona hoje'

const shownLines = 8
const shownItems = 10

function load(comparison: Comparacao): Block[] {
  const rows = comparison.pares.flatMap((pair, index) =>
    (['original', 'alterada'] as const).map((arm) => {
      const round = pair[arm]
      return [
        [`${index + 1} · ${arm === 'original' ? 'antes' : 'depois'}`],
        [num(round.respostas)],
        [percent(round.erros_percentual)],
        [ms(round.p95_ms)],
        [ms(round.p99_ms)],
      ]
    }),
  )
  const head = [
    'Rodada',
    'Chamadas feitas',
    'Erros',
    'Tempo da maioria (95 de cada 100)',
    'Tempo das mais lentas (99 de cada 100)',
  ]
  return [
    grid(head, rows, [1, 2, 3, 4]),
    note(
      'O log original de cada rodada está na pasta de evidências, em ',
      code(`rodadas/${comparison.id}-p<par>-<original ou alterada>/k6.log`),
      '.',
    ),
  ]
}

function responses(comparison: Comparacao): Block[] {
  const same = comparison.equivalencia
  if (!same) return []
  const total = paragraph(
    `${num(same.iguais)} de ${num(same.comparadas)} respostas ficaram iguais entre antes e depois.`,
  )
  if (same.diferencas.length) {
    const rows = same.diferencas
      .slice(0, shownItems)
      .map((item) => [[item.requisicao], [item.caminho], [item.original], [item.alterada]])
    return [total, grid(['Chamada', 'Campo', 'Antes', 'Depois'], rows)]
  }
  if (!same.requisicoes?.length) return [total]
  return [
    total,
    paragraph('Chamadas comparadas:'),
    bullets(same.requisicoes.map((item) => [code(item)])),
  ]
}

/** Statements that read the same in words are one row, with their calls added up. */
function queryRows(queries: NonNullable<Comparacao['consultas']>): string[][] {
  const rows = new Map<string, { words: string[]; before: number; after: number }>()
  const add = (items: Consulta[], arm: 'before' | 'after') => {
    for (const query of items) {
      const { acao, tabela } = describeSql(query.sql)
      const key = `${acao} ${tabela ?? ''}`
      const row = rows.get(key) ?? { words: [acao, tabela ?? '-'], before: 0, after: 0 }
      row[arm] += query.chamadas_por_requisicao
      rows.set(key, row)
    }
  }
  add(queries.original, 'before')
  add(queries.alterada, 'after')
  return [...rows.values()].map((row) => [...row.words, num(row.before), num(row.after)])
}

/** "GET /a: 13; GET /b: 103" becomes request and count. */
function perRequest(text: string | undefined): [string, string][] {
  return (text ?? '').split('; ').flatMap((item): [string, string][] => {
    const cut = item.lastIndexOf(': ')
    return cut < 0 ? [] : [[item.slice(0, cut), item.slice(cut + 2)]]
  })
}

/**
 * The totals name method and path only. A repeated one takes the users of the compared calls when
 * there is exactly one for each repetition, in the same order; otherwise it is numbered.
 */
function distinctNames(names: readonly string[], compared: readonly string[]): string[] {
  return names.map((name, index) => {
    const total = names.filter((other) => other === name).length
    if (total === 1) return name
    const order = names.slice(0, index).filter((other) => other === name).length
    const named = compared.filter((item) => item.startsWith(`${name} (`))
    return named.length === total ? named[order]! : `${name} (chamada ${order + 1} de ${total})`
  })
}

function growth({ ambiente, equivalencia }: Comparacao): Block[] {
  const before = perRequest(ambiente['consultas_por_requisicao_original'])
  const after = perRequest(ambiente['consultas_por_requisicao_alterada'])
  if (!before.length || before.length !== after.length) return []
  const names = distinctNames(
    before.map(([request]) => request),
    equivalencia?.requisicoes ?? [],
  )
  const rows = before.map(([, total], index) => [
    [code(names[index]!)],
    [total],
    [after[index]?.[1] ?? ''],
  ])
  return [
    paragraph('Total de consultas em cada tipo de chamada:'),
    grid(['Chamada', 'Antes', 'Depois'], rows, [1, 2]),
  ]
}

function queries(comparison: Comparacao): Block[] {
  if (!comparison.consultas) return []
  const measuredIn = comparison.ambiente.consultas_medidas_em
  const rows = queryRows(comparison.consultas).map((row) => row.map((value): Span[] => [value]))
  return [
    grid(['O que a consulta faz', 'Tabela do banco', 'Vezes antes', 'Vezes depois'], rows, [2, 3]),
    note(
      'Vezes em uma chamada da API',
      ...(measuredIn ? [' (', code(measuredIn), ')'] : []),
      '. O SQL completo está no painel.',
    ),
    ...growth(comparison),
  ]
}

function textFile(attachment: Extract<Attachment, { tipo: 'texto' }>, file: string): Block[] {
  const source = note('Arquivo completo: ', code(file))
  if (attachment.totalDeTestes) return [{ tipo: 'codigo', texto: attachment.totalDeTestes }, source]
  // Structured data is not readable here; the path is enough.
  if (/^\s*[[{]/.test(attachment.trecho)) return [source]
  const excerpt = attachment.trecho.split('\n').slice(0, shownLines).join('\n')
  return [{ tipo: 'codigo', texto: excerpt }, source]
}

function fileProof(
  finding: ReportFinding,
  evidence: Extract<Evidencia, { tipo: 'arquivo' }>,
  image: string,
): Block[] {
  const { arquivo } = evidence
  if (/^comparacoes\/[^/]+\.json$/.test(arquivo))
    return [paragraph('Os dados completos da comparação estão em ', code(arquivo), '.')]
  const attachment = finding.anexos.get(evidence.id)
  if (attachment?.tipo === 'texto' && !arquivo.endsWith('.json'))
    return textFile(attachment, arquivo)
  if (attachment?.tipo !== 'imagem') return [paragraph('Arquivo: ', code(arquivo))]
  const extension = attachment.dados.startsWith('data:image/png') ? 'png' : 'jpg'
  const picture = {
    arquivo: `imagens/${image}.${extension}`,
    dados: attachment.dados,
    alt: evidence.mostra,
    legenda: arquivo,
    largura: 0,
  }
  return [{ tipo: 'imagens', itens: [picture] }]
}

function searchProof(evidence: Extract<Evidencia, { tipo: 'busca' }>): Block[] {
  const total = evidence.ocorrencias.length
  const found = paragraph(
    'Procuramos ',
    code(evidence.texto),
    ` no código. Lugares encontrados: ${num(total)}.`,
  )
  if (!total) return [found]
  const places = evidence.ocorrencias.slice(0, shownItems).map((hit): Span[] => [code(hit)])
  const rest = total > shownItems ? [[`mais ${num(total - shownItems)}`]] : []
  return [found, bullets([...places, ...rest])]
}

function agentBlocks(finding: ReportFinding, evidence: Evidencia, image: string): Block[] {
  if (evidence.tipo === 'arquivo') return fileProof(finding, evidence, image)
  if (evidence.tipo === 'busca') return searchProof(evidence)
  const where = paragraph(code(`${evidence.arquivo}:${evidence.linha}`))
  // The code of the cause is already printed in the solution.
  if (finding.achado.causa.evidencias.includes(evidence.id))
    return [where, paragraph('Trecho já mostrado; ', see(todayHeading), '.')]
  return [where, { tipo: 'codigo', texto: evidence.trecho }]
}

function measuredProofs(comparison: Comparacao) {
  const same = comparison.equivalencia
  const allSame = same !== null && same.iguais === same.comparadas
  return [
    { chave: 'carga', nome: 'teste de carga', blocos: load(comparison) },
    {
      chave: 'respostas',
      nome: allSame ? 'respostas iguais' : 'respostas comparadas',
      blocos: responses(comparison),
    },
    { chave: 'consultas', nome: 'consultas ao banco', blocos: queries(comparison) },
  ].filter((item) => item.blocos.length)
}

/** Every proof of a ticket, numbered: the measured ones first, then those of the agent. */
export function buildProofs(finding: ReportFinding, comparison: Comparacao): Proof[] {
  const measured = measuredProofs(comparison)
  const { id, evidencias } = finding.achado
  const agent = evidencias.map((evidence, index) => ({
    chave: evidence.id,
    nome: evidence.mostra,
    blocos: agentBlocks(finding, evidence, `${id}-prova-${measured.length + index + 1}`),
  }))
  return [...measured, ...agent].map(({ chave, nome, blocos }, index) => {
    const titulo = `Prova ${index + 1}: ${nome}`.replace(/\s+/g, ' ')
    return { chave, titulo, blocos: [title(3, titulo), ...blocos] }
  })
}

/** Links to proofs by their keys, separated; keys without a proof are left out. */
export function proofLinks(proofs: readonly Proof[], keys: readonly string[]): Span[] {
  return keys
    .flatMap((key) => proofs.find((item) => item.chave === key) ?? [])
    .flatMap((proof, index): Span[] => (index ? ['; ', see(proof.titulo)] : [see(proof.titulo)]))
}
