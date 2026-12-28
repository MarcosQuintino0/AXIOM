/**
 * Sentences of a document that state a rule. The text is copied. A sentence that is cut, tentative
 * or without its context carries a doubt, so it never becomes an expected result by itself.
 */
import { type Declaration, declarationOf, isWatched } from './document-declarations.js'
import { type Block, type Doubt, type Outline, plain, type Statement } from './document-text.js'
import type { SourceFile } from './sources.js'
import { shorten } from './words.js'

const maxText = 600

const normative =
  /(?:^|[^\p{L}])(?:deve(?:m|r[áa])?|não (?:pode|aceita|permite)m?|não (?:é|são) (?:poss[íi]ve(?:l|is)|permitid[oa]s?)|nunca|sempre|s[óo]|somente|apenas|m[áa]ximo|m[íi]nimo|m[áa]x\.|m[íi]n\.|limite de|obrigat[óo]ri[oa]s?|exige(?:m)?|precisa(?:m)?|impede|bloqueia|recusa|proibid[oa]|quando|enquanto|corresponde(?:m)?|must|shall|cannot|never|always|only|at (?:most|least)|required)(?=$|[^\p{L}])/iu
/** "Até 5 unidades" is a limit. A sentence that opens with "Até 2024" is a date. */
const upTo = /(?<!\p{L})(?!^até (?:19|20)\d\d(?!\d))(?:até|up to) (?:R\$ ?)?\d/iu
const states = (text: string) => normative.test(text) || upTo.test(text)

const acceptance =
  /^(?:acceptance (?:criteria|conditions)|crit[ée]rios de (?:aceite|aceita[çc][ãa]o)|requisitos de aceite)(?!\p{L})/iu
const exception =
  /^[^\p{L}]*(?:exce(?:ção|ções|cao|coes|to)|com exceção|salvo|a não ser|unless|except(?:ions?)?)(?!\p{L})/iu
/** These sentences only make sense together with the one before them. */
const dependent =
  /^(?:mas|por[ée]m|contudo|todavia|entretanto|no entanto|caso contrário|n?esse caso|neste caso|nesses casos|el[ea]s?|isso|isto|but|however|otherwise|in (?:this|that) case|it|they)(?!\p{L})/iu

const marker =
  'todo|fixme|tbd|wip|draft|rascunho|hip[óo]teses?|hypothesis|propostas?|proposal|sugest(?:ão|ões)|ideias?|d[úu]vidas?|pendente|revogad[oa]s?|obsolet[oa]s?|descontinuad[oa]s?|deprecated|em discussão|em aberto|(?:a|para) (?:confirmar|definir|validar)|não (?:confirmad|aprovad|definid)[oa]s?'
const tentativeText = [
  new RegExp(String.raw`^[^\p{L}]*(?:${marker})\s*[\])]?\s*[:–—\-]`, 'iu'),
  new RegExp(String.raw`[\[(](?:${marker})(?!\p{L})[^\])]*[\])]`, 'iu'),
  /(?<!\p{L})(?:TODO(?!\s+\p{Lu}{2})|FIXME|TBD)(?!\p{L})/u,
  /(?<!\p{L})(?:talvez|ainda não (?:foi |est[áa] )?(?:decidi|defini|confirma|aprova)d[oa]|a (?:confirmar|definir)[.!]?$)/iu,
]
/** Words such as "Propostas" can be the name of a screen, so a heading needs a clearer sign. */
const tentativeHeading =
  /(?<!\p{L})(?:TODO:|TBD|hip[óo]teses?|revogad[oa]s?|obsolet[oa]s?|descontinuad[oa]s?|deprecated|a (?:confirmar|definir)|em discussão|(?:quest|pergunt|ponto|d[úu]vida)\p{L}* em aberto|open questions)(?!\p{L})|^(?:rascunho|draft|d[úu]vidas)(?!\p{L})/iu

const unsettled =
  'rascunho|draft|wip|propost[oa]|proposed|em (?:discussão|revisão|elaboração)|in review|obsolet[oa]|deprecated|descontinuad[oa]|revogad[oa]|superseded|substitu[íi]d[oa]|rejeitad[oa]|rejected|hip[óo]tese|pendente|não aprovad[oa]'
const frontState = new RegExp(
  String.raw`^(?:(?:status|situa[çc][ãa]o|estado|state)\s*:\s*["']?(${unsettled})(?!\p{L})|(draft)\s*:\s*true)`,
  'imu',
)
const textState = new RegExp(String.raw`^(?:status|situação)\s*:\s*(${unsettled})(?!\p{L})`, 'iu')
const onlyState = new RegExp(String.raw`^(${unsettled})(?!\p{L})`, 'iu')

/** The last word asks for something that did not come. */
const cut =
  /(?:(?<!\p{L})(?:d[aeo]s?|em|n[ao]s?|[ao]s?|ou|por|para|com|que|até|entre|the|of|to|than|m[áa]x|m[íi]n)\.?|:)$/u
const abbreviation =
  /(?:^|[^\p{L}])(?:m[áa]x|m[íi]n|ex|art|n[ºo]?|sra?|dra?|etc|aprox|obs|p[áa]gs?|fig|ref|inc|tel|n[úu]m|vs|cap|qtde?|ltda|e\.g|i\.e|\p{L})\.$/iu
/** Columns that usually hold rules, such as "Limite". */
const ruleColumn = /obrigat|limite|regra|valida|m[áa]x|m[íi]n|tamanho|formato|required|limit|rule/i
/** A label such as "Regras:" adds nothing to the items below it. */
const label = /^(?:regras?|valida|requisitos?|observa|nota|importante|rules?)[^.]{0,40}:$/i

const reasons = {
  tentative: 'O documento apresenta isto como provisório, revogado ou ainda sem confirmação.',
  question: 'O documento faz uma pergunta. Isso não confirma um resultado esperado.',
  incomplete: 'A frase termina sem dizer o limite ou o complemento.',
  fragment: 'O trecho é curto demais para dizer sozinho o que deve acontecer.',
  long: `O trecho passa de ${maxText} caracteres. O mapa mostra só o começo e não sugere um caso.`,
  exception: 'O documento traz esta exceção separada, sem dizer a qual regra ela se aplica.',
  table: 'A tabela traz regras em colunas. O mapa não transforma cada célula em um caso.',
  redacted: 'Parte da frase parece uma credencial e foi escondida. O resultado ficaria incompleto.',
  observed:
    'O texto conta o que foi visto ou o que costuma acontecer. Isso não confirma uma regra.',
  dated: 'A vigência depende de uma data. O documento não diz se ela vale para esta versão.',
  declarative: 'O texto descreve um comportamento, sem deixar claro se ele é uma regra desta tela.',
} as const
type Reason = keyof typeof reasons

/** A question about a text of a document, with the reason why it is not a rule yet. */
export const doubtAbout = (reason: Reason, text: string): Doubt => ({
  kind: reason,
  title: `Confirmar: ${shorten(text, 90)}`,
  missing: reasons[reason],
  next: 'Confirme a regra com quem cuida do produto e deixe a documentação sem essa dúvida.',
})

/** Sentences of one paragraph. In doubt two sentences stay together, so nothing is cut. */
function sentences(text: string): string[] {
  const list: string[] = []
  for (const part of text.split(/(?<=[.!?]["”)]?) (?=["“]?\p{Lu})/u)) {
    const last = list.at(-1)
    const joined = abbreviation.test(last ?? '') || exception.test(part) || dependent.test(part)
    if (last !== undefined && joined) list[list.length - 1] = `${last} ${part}`
    else list.push(part)
  }
  return list
}

/** Where a block is, by the headings above it. */
interface Scope {
  section: string
  parents: string[]
  book: string
  /** Every item is a rule, even without a word such as "deve". */
  criteria: boolean
  exceptions: boolean
  tentative: boolean
}

class RuleReader {
  private readonly list: Statement[] = []
  /** Lines with declarations that nothing here could classify. */
  readonly unread: number[] = []
  private readonly headings: { depth: number; title: string }[] = []
  /** Heading that says the kind of its items and not their subject. */
  private special = ''
  /** Sentences that end with a colon, such as "O cupom não pode:", with the items below them. */
  private leads: { depth: number; text: string }[] = []
  private siblings = 0
  /** Rule at the end of the previous block, which an exception can complete. */
  private last: Statement | undefined
  private previous: Block | undefined

  constructor(
    private readonly file: SourceFile,
    private readonly draft: boolean,
  ) {}

  private scope(): Scope {
    const titles = this.headings.map(({ title }) => title)
    const book = this.headings[0]?.depth === 1 ? (titles[0] ?? '') : ''
    return {
      section: titles.at(-1) ?? '',
      parents: titles.slice(book ? 1 : 0, -1).toReversed(),
      book,
      criteria: acceptance.test(this.special),
      exceptions: exception.test(this.special),
      tentative: this.draft || titles.some((text) => tentativeHeading.test(text)),
    }
  }

  private heading({ text, depth }: Block) {
    const title = plain(text)
    this.special = acceptance.test(title) || exception.test(title) ? title : ''
    // The subject stays the one above a heading that only says "Critérios de aceite".
    if (this.special) return
    while ((this.headings.at(-1)?.depth ?? 0) >= depth) this.headings.pop()
    this.headings.push({ depth, title })
  }

  private reasonFor(text: string, item: boolean): Reason | undefined {
    const { tentative, exceptions } = this.scope()
    const checks: readonly (readonly [Reason, boolean])[] = [
      ['long', text.length > maxText],
      ['redacted', text.includes('[REDACTED]')],
      ['tentative', tentative || tentativeText.some((sign) => sign.test(text))],
      ['question', /\?["”)]?$/.test(text)],
      ['observed', isWatched(text)],
      ['exception', exceptions],
      ['incomplete', cut.test(text) || (!item && text.endsWith(','))],
      ['fragment', text.length < 15 && !/\d/.test(text)],
    ]
    return checks.find(([, found]) => found)?.[0]
  }

  private state(text: string, line: number, item: boolean, reason?: Reason) {
    const { section, parents, book } = this.scope()
    const why = reason ?? this.reasonFor(text, item)
    const shown = text.length > maxText ? shorten(text, maxText).slice(0, -1) : text
    const statement: Statement = {
      ...{ text: shown, line, section, parents, book, origin: 'document' },
      ...{ file: this.file.key, title: this.file.path.split('/').at(-1) ?? this.file.path },
      ...(why && { doubt: doubtAbout(why, shown) }),
    }
    this.list.push(statement)
    return statement
  }

  /** An exception written apart belongs to the rule before it, when there is only one. */
  private except(block: Block, text: string) {
    const { previous, last } = this
    const own =
      previous?.kind === 'text' ||
      (previous?.kind === 'item' && (block.depth > previous.depth || this.siblings === 2))
    if (!last || last.doubt || !own) {
      this.state(text, block.line, true, 'exception')
      return
    }
    this.list.pop()
    const joint = block.kind === 'item' ? ' - ' : ' '
    this.last = this.state(`${last.text}${joint}${text}`, last.line, true)
  }

  /** Sentences of a block that are rules. The last one can still receive an exception. */
  private sentences(parts: readonly string[], { text, line, kind }: Block, forced: boolean) {
    this.last = undefined
    const lines = text.split('\n').map(plain)
    const whole = lines.join(' ')
    let start = 0
    for (const part of parts) {
      // The first words can be on two lines, so the place is searched in the joined text.
      const found = whole.indexOf(part.slice(0, 40), start)
      if (found >= 0) start = found
      let end = 0
      const current = Math.max(
        lines.findIndex((entry) => (end += entry.length + 1) > start),
        0,
      )
      const item = kind === 'item'
      this.last =
        forced || states(part)
          ? this.state(part, line + current, item)
          : this.declare(part, line + current, item)
    }
  }

  /** A sentence without a normative word is a rule, a question or a line for the person to read. */
  private declare(text: string, line: number, item: boolean) {
    const { section, parents, tentative } = this.scope()
    const found: Declaration | undefined = declarationOf(text, [section, ...parents])
    if (!found) return undefined
    if (found === 'unread') {
      if (!tentative) this.unread.push(line)
      return undefined
    }
    const reason = this.reasonFor(text, item) ?? (found === 'rule' ? undefined : found)
    const statement = this.state(text, line, item, reason)
    if (!reason) statement.declared = true
    return statement
  }

  /** The sentence above this block that its text completes. */
  private enter({ kind, depth }: Block) {
    const item = kind === 'item'
    this.leads = item ? this.leads.filter((lead) => lead.depth < depth) : []
    this.siblings = item ? this.siblings + 1 : 0
    return this.leads.at(-1)?.text ?? ''
  }

  private block(block: Block, next: Block | undefined) {
    const lead = this.enter(block)
    const text = plain(block.text)
    if (!text) return
    if (exception.test(text) && !lead) return this.except(block, text)
    const { criteria, exceptions } = this.scope()
    const forced = (criteria && block.kind === 'item') || exceptions
    const parts = forced || lead ? [`${lead} ${text}`.trim()] : sentences(text)
    if (next?.kind === 'item' && text.endsWith(':')) this.hold(parts, block, next, lead)
    this.sentences(parts, block, forced)
  }

  /** Keep the sentence that the items below complete. It is not a rule without them. */
  private hold(parts: string[], { kind, depth }: Block, next: Block, lead: string) {
    const level = kind === 'item' ? depth : -1
    if (next.depth <= level) return
    const own = parts.pop() ?? ''
    this.leads.push({ depth: level, text: label.test(own) ? lead : own })
  }

  /** A row is a rule only when one of its cells is a sentence. The others need a person. */
  private table(rows: readonly Block[]) {
    const [first] = rows
    const names = first?.header ? plain(first.text) : ''
    let left = false
    for (const row of rows) {
      if (row.header) continue
      const cells = row.text.split('|').map(plain)
      if (cells.some((cell) => cell.split(' ').length > 2 && states(cell)))
        this.state(plain(row.text), row.line, true)
      else left ||= ruleColumn.test(names) || cells.some(states)
    }
    if (left && first) this.state(names || plain(first.text), first.line, true, 'table')
  }

  read(blocks: readonly Block[]) {
    for (const [index, block] of blocks.entries()) {
      if (block.kind === 'text' || block.kind === 'item') this.block(block, blocks[index + 1])
      else {
        this.last = undefined
        this.leads = []
        this.siblings = 0
      }
      if (block.kind === 'heading') this.heading(block)
      if (block.kind === 'row' && (block.header || this.previous?.kind !== 'row')) {
        const rest = blocks.slice(index + 1)
        const end = rest.findIndex((entry) => entry.kind !== 'row' || entry.header)
        this.table([block, ...(end < 0 ? rest : rest.slice(0, end))])
      }
      this.previous = block
    }
    return this.list
  }
}

/** Whether the document itself says that it is not in force. */
function stateOf({ front, blocks }: Outline) {
  const [, status, draft] = frontState.exec(front) ?? []
  if (status ?? draft) return status ?? draft
  for (const [index, block] of blocks.slice(0, 12).entries()) {
    const text = plain(block.text)
    const above = blocks[index - 1]
    const under = above?.kind === 'heading' && /^status$/i.test(plain(above.text))
    const found = textState.exec(text) ?? (under ? onlyState.exec(text) : undefined)
    if (found) return found[1]
  }
  return undefined
}

export interface DocumentReading {
  statements: Statement[]
  gaps: string[]
}

/** Rules of one Markdown document, and what could not be read in it. */
export function proseRules(file: SourceFile, outline: Outline): DocumentReading {
  const gaps: string[] = []
  const state = stateOf(outline)
  if (state)
    gaps.push(`${file.path} está marcado como “${state}”. As regras dele entram só como perguntas.`)
  if (outline.open)
    gaps.push(`${file.path} tem um comentário sem fim. O texto depois dele ficou fora da leitura.`)
  const reader = new RuleReader(file, !!state)
  const statements = reader.read(outline.blocks)
  if (reader.unread.length) gaps.push(unreadGap(file.path, reader.unread))
  return { statements, gaps }
}

/** One line for each document, so that the person knows where to look. */
function unreadGap(path: string, found: readonly number[]) {
  const lines = [...new Set(found)]
  const rest = lines.length > 10 ? ` e mais ${lines.length - 10}` : ''
  return `${path}: ${found.length} frase(s) que o mapa não reconheceu como regra. Confira as linhas ${lines.slice(0, 10).join(', ')}${rest}.`
}
