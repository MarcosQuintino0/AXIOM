/** The ticket is assembled as a list of blocks, which the Markdown renderer only paints. */

export type Span =
  | string
  | { tipo: 'forte' | 'codigo'; texto: string }
  /** Link to a file next to the ticket. */
  | { tipo: 'link'; texto: string; arquivo: string }

export type Rich = Span[]

export interface Picture {
  /** Path relative to the `chamados` folder. */
  arquivo: string
  /** Data URI of the image. */
  dados: string
  alt: string
  legenda: string
  /** Unmarked print written next to a marked one. */
  original?: { arquivo: string; dados: string }
}

export type Block =
  | { tipo: 'titulo'; nivel: 1 | 2 | 3; texto: string }
  | { tipo: 'paragrafo'; conteudo: Rich }
  | { tipo: 'lista'; itens: Rich[] }
  | { tipo: 'tabela'; colunas: string[]; linhas: Rich[][]; numericas: number[] }
  | { tipo: 'imagens'; itens: Picture[] }
  | { tipo: 'diff'; texto: string }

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

/** List of items. */
export const bullets = (itens: Rich[]): Block => ({ tipo: 'lista', itens })

/** Table; `numericas` are the columns aligned to the right. */
export const grid = (colunas: string[], linhas: Rich[][], numericas: number[] = []): Block => ({
  tipo: 'tabela',
  colunas,
  linhas,
  numericas,
})
