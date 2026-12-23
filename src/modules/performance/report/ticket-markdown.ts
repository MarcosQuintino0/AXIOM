import type { Block, Picture, Rich, Span } from './ticket-blocks.js'

/** Make external text inert: no markup, links, table cells or emphasis of its own. */
function escapeText(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/[\\`*[\]|~]/g, '\\$&')
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '\\_')
}

/** Text at the start of a line must not turn into a heading or a list. */
function atLineStart(text: string): string {
  return text.replace(/^([#+-])/, '\\$1').replace(/^(\d+)([.)])/, '$1\\$2')
}

/** A backtick run longer than any inside the content. */
function fenceFor(content: string, minimum: number): string {
  const runs = [...content.matchAll(/`+/g)].map((match) => match[0].length + 1)
  return '`'.repeat(Math.max(minimum, ...runs))
}

function inlineCode(content: string): string {
  const text = content.replace(/\s+/g, ' ')
  const fence = fenceFor(text, 1)
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : ''
  return `${fence}${pad}${text}${pad}${fence}`
}

function span(part: Span): string {
  if (typeof part === 'string') return escapeText(part)
  if (part.tipo === 'link') return `[${escapeText(part.texto)}](#${part.destino})`
  return part.tipo === 'codigo' ? inlineCode(part.texto) : `**${escapeText(part.texto)}**`
}

const rich = (parts: Rich) => parts.map(span).join('')

/** A pipe splits a cell even inside code; escaped text already has its pipes escaped. */
function cell(parts: Rich): string {
  return parts
    .map((part) =>
      typeof part !== 'string' && part.tipo === 'codigo'
        ? span(part).replaceAll('|', '\\|')
        : span(part),
    )
    .join('')
}

function table(block: Extract<Block, { tipo: 'tabela' }>): string {
  const head = block.colunas.map((name) => escapeText(name))
  const rule = block.colunas.map((_, index) => (block.numericas.includes(index) ? '--:' : '---'))
  const rows = [head, rule, ...block.linhas.map((row) => row.map(cell))]
  return rows.map((row) => `| ${row.join(' | ')} |`).join('\n')
}

const picture = (item: Picture) =>
  `![${escapeText(item.alt)}](${item.arquivo})\n\n*${escapeText(item.legenda)}*`

function fenced(content: string, language: string): string {
  const fence = fenceFor(content, 3)
  return `${fence}${language}\n${content}\n${fence}`
}

type Painters = { [Kind in Block['tipo']]: (block: Extract<Block, { tipo: Kind }>) => string }

const painters: Painters = {
  titulo: (block) => `${'#'.repeat(block.nivel)} ${escapeText(block.texto)}`,
  paragrafo: (block) => atLineStart(rich(block.conteudo)),
  lista: (block) =>
    block.itens
      .map((item, index) => `${block.ordenada ? `${index + 1}.` : '-'} ${rich(item)}`)
      .join('\n'),
  caixas: (block) => block.itens.map((item) => `- [ ] ${escapeText(item)}`).join('\n'),
  tabela: table,
  imagens: (block) => block.itens.map(picture).join('\n\n'),
  codigo: (block) => fenced(block.texto, ''),
  diff: (block) => fenced(block.linhas.map((line) => line.texto).join('\n'), 'diff'),
}

function paint(block: Block): string {
  // type rationale: each painter is keyed by the kind of the block it receives.
  const painter = painters[block.tipo] as (value: Block) => string
  return painter(block)
}

/** Markdown of a ticket; images are referenced by their path next to the file. */
export function renderMarkdown(blocks: readonly Block[]): string {
  return `${blocks.map(paint).join('\n\n')}\n`
}
