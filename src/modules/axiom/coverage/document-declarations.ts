/**
 * Declarative sentences: what an operation causes, how long something is valid and how a value is
 * calculated, without a word such as "deve". The form of the sentence decides, never its subject
 * matter. What only looks like a rule is a question.
 */

/** `rule` still needs the heading of a screen above it. `unread` is only counted. */
export type Declaration = 'rule' | 'observed' | 'dated' | 'declarative' | 'unread'

const wordsIn = (text: string) => text.toLowerCase().match(/[\p{L}\d]+(?:-\p{L}+)*/gu) ?? []

const determiner = /^(?:[ao]s?|uma?|uns|umas|cada|tod[ao]s?|nenhuma?|the|an|each|every|no)$/

/** Nouns made from a verb, such as "renovação", "cancelamento" or "removal". */
const operation =
  /(?:ção|ções|são|sões|mentos?|agem|agens|tions?|ssions?|ments?|ovals?|renewals?)$|^(?:envio|cadastro|registro|estorno|bloqueio|desbloqueio|retorno|ajuste|troca|recusa|reabertura|abertura|busca|consulta)s?$/
/** Words with the same endings that name a thing or a circumstance. */
const thing =
  /^(?:condi|situa|op|se|fun|promo|descri|informa|documenta|introdu|organiza|institui|popula|rela|posi|no|aten|inten|esta|associa|cora|na|li|can|dire|tradi|configura)(?:ção|ções)$|^(?:sess|vers|vis|press|profiss|televis)(?:ão|ões)$|^(?:docu|departa|equipa|ele|mo|seg|regula|orça|aparta|monu|ali|medica|instru)mentos?$|^(?:mens|im|percent|porcent|vant|person|lingu|gar|bag)(?:agem|agens)$|^(?:options?|sections?|versions?|sessions?|conditions?|positions?|situations?|functions?|information|documentation|organizations?|documents?|departments?|environments?|elements?|equipment|comments?|moments?|segments?)$/
const agent = /^(?:sistema|aplicação|aplicativo|system|application)$/
const person =
  /^(?:equipes?|times?|empresas?|gerentes?|clientes?|usuári[oa]s?|atendentes?|pessoas?|funcionári[oa]s?|analistas?|(?:operador|colaborador|gestor)(?:es|as?)?|team|users?|customers?|managers?|operators?|staff|people)$/

/** Changes that a check can confirm, always in the present. */
const effect = new RegExp(
  [
    '^(?:(?:ger|cri|grav|registr|salv|adicion|acrescent|som|descont|aument|atualiz|alter|mud|apag',
    '|cancel|encerr|finaliz|inici|reinici|liber|conserv|preserv|fic|volt|retorn|pass|entr|envi',
    '|notific|habilit|desabilit|ativ|desativ|recalcul|zer|restaur)am?',
    '|(?:remov|permanec|reabr|devolv|transfer|inser)em?|(?:reduz|desfaz)(?:em)?|mant[ée]m|mantêm',
    '|(?:substitu|exclu|conclu|subtra|sa)(?:i|em)',
    '|(?:create|record|add|remove|delete|update|change|keep|clear|send|release|close|reopen',
    '|restore|increase|reduce|cancel|preserve)s?)$',
  ].join(''),
)
/** Showing something can be a rule or only the description of a page. */
const display =
  /^(?:mostram?|exibem?|inclu(?:i|em)|apresentam?|cont[ée]m|contêm|shows?|displays?|includes?)$/
const stateChange =
  /(?<!\p{L})(?:levam?|movem?|colocam?|moves?|takes?) [^.;:]{1,80}? (?:ao|à|para [oa]|em|to) (?:status|estado|situação|etapa|state|stage)(?!\p{L})/iu
/** After one of these words the next verb belongs to somebody else. */
const barrier =
  /^(?:que|quem|onde|cuj[oa]|é|são|está|estão|foi|foram|era|eram|tem|têm|which|that|who|is|are|was|were|has|have)$/

const trigger =
  /^(?:ao|após|depois de|assim que|on|upon|after) (?:(?:[ao]s?|the) )?(?:\p{L}+[aei]r|\p{L}+(?:ção|mento|agem|tion|ment|ing|oval|envio))(?!\p{L})/iu
const validity =
  /(?<!\p{L})(?:vale(?:m)?|vigora(?:m)?|expira(?:m)?|vence(?:m)?|perde(?:m)? a validade|passa(?:m)? a valer|entra(?:m)? em vigor|tem validade|expires?|(?:is|are) valid|takes? effect) (?:[^.;]{0,40} )?(?:até|a partir|por \d|por uma?|em \d|após|depois d[aeo]|durante|no (?:fim|início|dia)|na data|de \d|until|after|for \d|in \d|from|on)(?!\p{L})/iu
const year = /(?<!\d)(?:19|20)\d\d(?!\d)/
const formula =
  /(?<!\p{L})(?:é|são|is|are) (?:igual a|equal to|a soma d|a diferença entre|a média d|o produto d|the sum of|the difference between)|(?<!\p{L})(?:é|são) [ao]s? [^.,;]{3,120}? (?:menos|multiplicad[oa]s? por|dividid[oa]s? por) (?!a cada)(?:[ao]s? |\d)/iu

/** Said by who watched the product or the routine. It does not say what is right. */
const watched =
  /(?<!\p{L})(?:observ(?:amos|ou-se|ei)|vimos|percebemos|notamos|constatamos|aparentemente|parecem? que|costumam?|às vezes|geralmente|normalmente|em geral|usually|apparently|sometimes|we (?:saw|noticed|observed)|seems? to)(?!\p{L})/iu
const passing =
  /(?<!\p{L})(?:hoje|atualmente|no momento|por enquanto|na versão (?:anterior|antiga|atual)|erro conhecido|bug|currently|for now|known issue)(?!\p{L})/iu
const passingHeading =
  /(?<!\p{L})(?:observa(?:d[oa]s?|ções)|problemas? conhecidos?|situação atual|como (?:funciona|está) hoje|histórico|exemplos?|gloss[áa]rio|introdução|notas? de versão|changelog|known issues|current behaviou?r|examples?|glossary)(?!\p{L})/iu

const label = /^([^\s:]+(?: [^\s:]+){0,2}): (?=\p{L})(.+)$/u

/** Whether the text tells what somebody saw. It is not a rule even with a word such as "deve". */
export const isWatched = (text: string) => watched.test(text)

/** A verb of effect that belongs to the subject, near it or joined by "e". */
function hasEffect(words: readonly string[], from: number) {
  for (let index = from; index < words.length; index++) {
    const word = words[index] ?? ''
    if (barrier.test(word)) return false
    const negated = /^(?:não|not)$/.test(words[index - 1] ?? '')
    const before = words[negated ? index - 2 : index - 1] ?? ''
    if (effect.test(word) && (index - from < 7 || /^(?:e|and)$/.test(before)))
      return !person.test(before)
  }
  return false
}

const startsWithDeterminer = ([first = '']: readonly string[]) => determiner.test(first)
const isVerb = (word: string) => effect.test(word) || display.test(word)
/** Nothing here knows the current date, so a validity with a year needs a person. */
const ruleKind = (text: string) => (validity.test(text) && year.test(text) ? 'dated' : 'rule')

/** Position after the operation or the system that opens the sentence, or zero. */
function subjectEnd([first = '', noun = '']: readonly string[]) {
  const acts = agent.test(noun) || (operation.test(noun) && !thing.test(noun))
  return determiner.test(first) && acts ? 2 : 0
}

function isRule(text: string, words: readonly string[]) {
  if (formula.test(text)) return true
  if (trigger.test(text))
    return words.some((word) => effect.test(word)) && !words.some((word) => person.test(word))
  if (startsWithDeterminer(words) && validity.test(text)) return true
  const from = subjectEnd(words)
  return from > 0 && (hasEffect(words, from) || stateChange.test(text))
}

/** What a sentence without a normative word is. Undefined when it is not a declaration. */
export function declarationOf(
  source: string,
  headings: readonly string[],
): Declaration | undefined {
  // A label such as "Atenção:" is not the subject, and "Exemplo:" says what the sentence is.
  const text = source.replace(label, '$2')
  const titles = [source.slice(0, source.length - text.length), ...headings]
  const words = wordsIn(text)
  const rule = isRule(text, words)
  const seen = isWatched(text) || passing.test(text)
  if (!rule) {
    if (!seen && !startsWithDeterminer(words) && !trigger.test(text)) return undefined
    if (!words.some(isVerb)) return words.length > 3 ? 'unread' : undefined
  }
  if (seen || titles.some((title) => passingHeading.test(title))) return 'observed'
  return rule ? ruleKind(text) : 'declarative'
}
