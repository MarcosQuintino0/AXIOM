import { list, table } from './blocks.js'
import { esc } from './format.js'
import { document } from './style.js'
import { type Block, type Picture, type Rich, slug, type Span } from './ticket-blocks.js'
import { ticketStyle } from './ticket-style.js'

/** Above this width two screenshots side by side cannot be read on paper. */
const sideBySideWidth = 700

function span(part: Span): string {
  if (typeof part === 'string') return esc(part)
  if (part.tipo === 'link') return `<a href="#${esc(part.destino)}">${esc(part.texto)}</a>`
  const tag = part.tipo === 'forte' ? 'strong' : 'code'
  return `<${tag}>${esc(part.texto)}</${tag}>`
}

const rich = (parts: Rich) => parts.map(span).join('')

function figures(pictures: Picture[]): string {
  const narrow = pictures.every((item) => item.largura > 0 && item.largura <= sideBySideWidth)
  const side = narrow && pictures.length > 1 ? ' lado' : ''
  const items = pictures.map(
    (item) =>
      `<figure><img src="${item.dados}" alt="${esc(item.alt)}"><figcaption>${esc(item.legenda)}</figcaption></figure>`,
  )
  return `<div class="prints${side}">${items.join('')}</div>`
}

function diff(lines: Extract<Block, { tipo: 'diff' }>['linhas']): string {
  const rows = lines.map((line) => `<span class="${line.tipo}">${esc(line.texto) || ' '}</span>`)
  return `<pre class="diff"><code>${rows.join('')}</code></pre>`
}

type Painters = { [Kind in Block['tipo']]: (block: Extract<Block, { tipo: Kind }>) => string }

const painters: Painters = {
  titulo: (block) =>
    `<h${block.nivel} id="${esc(slug(block.texto))}">${esc(block.texto)}</h${block.nivel}>`,
  paragrafo: (block) => `<p${block.suave ? ' class="suave"' : ''}>${rich(block.conteudo)}</p>`,
  lista: (block) => {
    const tag = block.ordenada ? 'ol' : 'ul'
    return `<${tag}>${block.itens.map((item) => `<li>${rich(item)}</li>`).join('')}</${tag}>`
  },
  caixas: (block) =>
    list(block.itens)
      .replace('<ul>', '<ul class="aceite">')
      .replaceAll('<li>', '<li><span class="caixa"></span>'),
  tabela: (block) =>
    table(
      block.colunas,
      block.linhas.map((row) => row.map(rich)),
      block.numericas,
    ),
  imagens: (block) => figures(block.itens),
  codigo: (block) => `<pre><code>${esc(block.texto)}</code></pre>`,
  diff: (block) => diff(block.linhas),
}

function paint(block: Block): string {
  // type rationale: each painter is keyed by the kind of the block it receives.
  const painter = painters[block.tipo] as (value: Block) => string
  return painter(block)
}

/** Self-contained light page of a ticket, ready to print. */
export function renderHtml(heading: string, blocks: readonly Block[]): string {
  return document(esc(heading), ticketStyle, `<main>\n${blocks.map(paint).join('\n')}\n</main>`)
}
