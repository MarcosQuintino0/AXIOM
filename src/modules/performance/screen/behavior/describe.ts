import { missing, sameLines } from './lines.js'

/** The two sides of a difference, written for a person. */
export interface Described {
  original: string
  alterada: string
}

const ROLES: Record<string, string> = {
  alert: 'aviso de erro',
  button: 'botão',
  cell: 'célula',
  columnheader: 'cabeçalho',
  combobox: 'lista de escolha',
  heading: 'título',
  img: 'imagem',
  link: 'link',
  listitem: 'item',
  option: 'opção',
  row: 'linha',
  status: 'aviso',
  text: 'texto',
  textbox: 'campo',
}

/** One line of the reading without the markup of the accessibility tree. */
export function plain(line: string): string {
  return line
    .trim()
    .replace(/^- /, '')
    .replace(/^\/url:/, 'destino do link')
    .replace(/^([a-z]+)(?=[ :]|$)/, (role) => ROLES[role] ?? role)
    .replace(/ \[level=\d\]/, '')
    .replace('[disabled]', '(desabilitado)')
    .replace('[selected]', '(escolhido)')
    .replace('[checked]', '(marcado)')
    .replace(/:$/, '')
    .replaceAll('\t', ' · ')
    .slice(0, 100)
}

/** Quotes around a text that has none of its own. */
const quoted = (text: string) => (text.includes('"') ? text : `"${text}"`)

const count = (total: number, one: string, many: string) =>
  `${total.toLocaleString('pt-BR')} ${total === 1 ? one : many}`

const cells = (line: string) => line.split('\t')

/** First line of the block of table rows that holds this one: the names of the columns. */
function headerOf(lines: readonly string[], line: string): string {
  let at = lines.indexOf(line)
  while (at > 0 && lines[at - 1]!.includes('\t')) at--
  return lines[at] ?? ''
}

interface Pair {
  before: string
  after: string
}

/** Position of the only cell that differs between two rows, when there is exactly one. */
function onlyColumn({ before, after }: Pair): number | undefined {
  const [left, right] = [cells(before), cells(after)]
  if (left.length < 2 || left.length !== right.length) return undefined
  const found = left.flatMap((cell, i) => (cell === right[i] ? [] : [i]))
  return found.length === 1 ? found[0] : undefined
}

/** "a coluna X mudou em N linhas" when every changed row differs in that same column. */
function sameColumn(original: readonly string[], pairs: Pair[]): Described | undefined {
  const column = onlyColumn(pairs[0]!)
  if (column === undefined || pairs.some((pair) => onlyColumn(pair) !== column)) return undefined
  const { before, after } = pairs[0]!
  const name = cells(headerOf(original, before))[column]
  const [was, is] = [cells(before)[column]!, cells(after)[column]!]
  return {
    original: `antes: ${was}`,
    alterada: `a coluna "${name}" mudou em ${count(pairs.length, 'linha', 'linhas')}; exemplo: ${was} virou ${is}`,
  }
}

/** A whole column gone: the row of names lost a cell. */
function lostColumn(original: readonly string[], pairs: Pair[]): Described | undefined {
  const header = pairs.find(
    ({ before, after }) =>
      before.includes('\t') &&
      headerOf(original, before) === before &&
      cells(after).length < cells(before).length,
  )
  if (!header) return undefined
  const names = missing(cells(header.before), cells(header.after))
  if (!names.length) return undefined
  return {
    original: `antes: ${plain(header.before)}`,
    alterada: `a coluna "${names.join('", "')}" não aparece mais (${count(pairs.length, 'linha mudou', 'linhas mudaram')})`,
  }
}

function replaced(original: readonly string[], gone: string[], appeared: string[]): Described {
  const size = Math.min(gone.length, appeared.length)
  const pairs = gone.slice(0, size).map((before, i) => ({ before, after: appeared[i]! }))
  const column = lostColumn(original, pairs) ?? sameColumn(original, pairs)
  if (column) return column
  const { before, after } = pairs[0]!
  const rest = [
    gone.length > size ? `; ${count(gone.length - size, 'outra sumiu', 'outras sumiram')}` : '',
    appeared.length > size
      ? `; ${count(appeared.length - size, 'outra apareceu', 'outras apareceram')}`
      : '',
  ].join('')
  return {
    original: `antes: ${plain(before)}`,
    alterada: `${count(size, 'linha mudou', 'linhas mudaram')}; exemplo: ${quoted(plain(before))} virou ${quoted(plain(after))}${rest}`,
  }
}

/** What a person needs to know about two different readings, or undefined when they are equal. */
export function describeDifference(
  original: readonly string[],
  changed: readonly string[],
): Described | undefined {
  if (sameLines(original, changed)) return undefined
  const gone = missing(original, changed)
  const appeared = missing(changed, original)
  if (gone.length && appeared.length) return replaced(original, gone, appeared)
  if (gone.length)
    return {
      original: `estava na tela: ${quoted(plain(gone[0]!))}`,
      alterada: `sumiu (${count(gone.length, 'linha', 'linhas')})`,
    }
  if (appeared.length)
    return {
      original: 'não tinha',
      alterada: `apareceu: ${quoted(plain(appeared[0]!))} (${count(appeared.length, 'linha', 'linhas')})`,
    }
  const at = original.findIndex((line, i) => line !== changed[i])
  return {
    original: `ordem antes: ${original
      .slice(at, at + 3)
      .map(plain)
      .join(' | ')}`,
    alterada: `a ordem mudou: ${changed
      .slice(at, at + 3)
      .map(plain)
      .join(' | ')}`,
  }
}
