/**
 * The ticket is assembled once as a list of blocks. The HTML and Markdown renderers only paint
 * these blocks, so the two files cannot say different things.
 */

export type Span =
  | string
  | { tipo: 'forte' | 'codigo'; texto: string }
  | { tipo: 'link'; texto: string; destino: string }

export type Rich = Span[]

export interface Picture {
  /** Path relative to the `chamados` folder. */
  arquivo: string
  /** Data URI of the same image. */
  dados: string
  alt: string
  legenda: string
  /** Pixels; 0 when unknown. */
  largura: number
  /** Unmarked print written next to a marked one. */
  original?: { arquivo: string; dados: string }
}

export type DiffKind = 'mais' | 'menos' | 'meta' | 'igual'

export type Block =
  | { tipo: 'titulo'; nivel: 1 | 2 | 3; texto: string }
  | { tipo: 'paragrafo'; conteudo: Rich; suave?: boolean }
  | { tipo: 'lista'; ordenada: boolean; itens: Rich[] }
  | { tipo: 'caixas'; itens: string[] }
  | { tipo: 'tabela'; colunas: string[]; linhas: Rich[][]; numericas: number[] }
  | { tipo: 'imagens'; itens: Picture[] }
  | { tipo: 'codigo'; texto: string }
  | { tipo: 'diff'; linhas: { tipo: DiffKind; texto: string }[] }

/** Text in bold. */
export const bold = (texto: string): Span => ({ tipo: 'forte', texto })
/** Path, command or identifier. */
export const code = (texto: string): Span => ({ tipo: 'codigo', texto })

/** Heading of a section. */
export const title = (nivel: 1 | 2 | 3, texto: string): Block => ({
  tipo: 'titulo',
  nivel,
  texto: texto.replace(/\s+/g, ' ').trim(),
})

/** Ordinary paragraph. */
export const paragraph = (...conteudo: Span[]): Block => ({ tipo: 'paragrafo', conteudo })

/** Paragraph of secondary information, in a softer color. */
export const note = (...conteudo: Span[]): Block => ({
  tipo: 'paragrafo',
  conteudo,
  suave: true,
})

/** List of items, numbered when the order matters. */
export const bullets = (itens: Rich[], ordenada = false): Block => ({
  tipo: 'lista',
  ordenada,
  itens,
})

/** Table; `numericas` are the columns aligned to the right. */
export const grid = (colunas: string[], linhas: Rich[][], numericas: number[] = []): Block => ({
  tipo: 'tabela',
  colunas,
  linhas,
  numericas,
})

/** Anchor that GitHub, VS Code and the HTML ticket derive from a heading. */
export function slug(heading: string): string {
  return heading
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, '')
    .replaceAll(' ', '-')
}

/** "ver <heading>", linked to that heading of the same ticket. */
export const see = (heading: string): Span => ({
  tipo: 'link',
  texto: `ver ${heading}`,
  destino: slug(heading),
})
