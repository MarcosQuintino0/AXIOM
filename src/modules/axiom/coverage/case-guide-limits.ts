/** Numbers of a rule and the values next to them. Nothing here says what the product must answer. */

const months =
  'janeiro|fevereiro|março|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro'
/** Things without fractions, whose next value is certain. */
const countable =
  'caracter(?:es)?|caractere|letras?|dígitos?|casas|itens|item|arquivos?|fotos?|imagens|dias?|tentativas?|vezes|vez|parcelas?|pessoas?|linhas?|characters?|letters?|digits?|items?|files?|days?|times|attempts?'
const measured =
  'mil|milhões|unidades?|reais|horas?|minutos?|meses|anos?|kg|km|cm|MB|GB|hours?|years?'
const dated = String.raw`\d{1,2}/\d{1,2}(?:/\d{2,4})?|\d{1,2} de (?:${months})(?: de \d{4})?`
const number = String.raw`${dated}|(?:R\$ ?)?\d+(?:[.,:]\d+)*(?: ?%|h(?:\d\d)?)?(?: (?:${countable}|${measured}))?`
const end = String.raw`(?![\p{L}\d])`

const below = '(?:menor|inferior)(?:es)?'
const above = '(?:maior|superior)(?:es)?'
const equal = '(?:igual|iguais)'
const than = '(?:a|à|que|do que)'
const being = '(?: permitid[oa]| aceit[oa])?(?: é de| será de| é| será| de|:)?'

type Kind = 'most' | 'least' | 'over' | 'under' | 'exact'
/** The inclusive forms contain the words of the strict ones. */
const forms: readonly (readonly [Kind, string])[] = [
  [
    'most',
    `(?:no )?máxim[oa]${being}|limite${being}|até|${below} ou ${equal} ${than}|${equal} ou ${below} ${than}|at most|up to`,
  ],
  [
    'least',
    `(?:no )?mínim[oa]${being}|pelo menos|ao menos|a partir d[aeo]|${above} ou ${equal} ${than}|${equal} ou ${above} ${than}|at least`,
  ],
  [
    'over',
    String.raw`mais (?:de|que|do que)|acima d[aeo]|${above} ${than}|pass(?:a|am|ar|e|em) d[aeo]|ultrapass\p{L}+|exced\p{L}+|super(?:a|am|ar|e|em)|more than|above|exceeds?`,
  ],
  ['under', `menos (?:de|que|do que)|abaixo d[aeo]|${below} ${than}|less than|below`],
  ['exact', 'exatamente|deve(?:m|rá)? (?:ter|conter|possuir)|exactly'],
]
const patterns = forms.map(
  ([kind, words]) =>
    [
      kind,
      new RegExp(
        String.raw`(?<!\p{L})(?:${words}) (?:(?:[ao]s?|às) )?((?:${number}|uma? \p{L}+)${end})`,
        'giu',
      ),
    ] as const,
)
const range = new RegExp(
  String.raw`(?<!\p{L})(?:(entre|between)|de) ((?:${number})${end}) (?:e|a|até|and) ((?:${number})${end})`,
  'iu',
)

/** The closest value on one side. It is only calculated when the rule leaves no doubt about it. */
function beside(value: string, side: 1 | -1) {
  if (new RegExp(`^(?:${dated})$`, 'iu').test(value))
    return side > 0 ? `o dia seguinte a ${value}` : `o dia anterior a ${value}`
  if (/^uma? /iu.test(value)) return side > 0 ? 'dois' : 'nenhum'
  const [, whole] = new RegExp(String.raw`^(\d+) (?:${countable})$`, 'iu').exec(value) ?? []
  const count = Number(whole)
  if (count > 0 && Number.isSafeInteger(count + side)) return String(count + side)
  return `um valor logo ${side > 0 ? 'acima' : 'abaixo'} de ${value}`
}

export interface Limit {
  /** Words of the rule that give the limit. */
  phrase: string
  steps: string[]
}

/** "Mais de um" is a limit. "Até um gerente aprovar" and "passa de 2 para 3" are not. */
const isLimit = (phrase: string, value: string, rest: string) =>
  /^uma? /iu.test(value)
    ? /^(?:no m|pelo menos|ao menos|mais de)/iu.test(phrase)
    : !(/^pass/iu.test(phrase) && /^ para /iu.test(rest))

function stepsOf(kind: Kind, phrase: string, value: string, act: string): string[] {
  if (kind === 'exact') {
    const sure = /^exa/iu.test(phrase)
      ? 'Os dois ficam fora do que a regra pede.'
      : 'A regra não diz se aceita mais ou menos que isso. Confirme antes de apontar um defeito.'
    return [
      `${act} com ${value}, como pede “${phrase}”. Anote a resposta.`,
      `Repita com ${beside(value, -1)} e depois com ${beside(value, 1)}, sem mudar o resto. ${sure}`,
    ]
  }
  const next = beside(value, kind === 'most' || kind === 'over' ? 1 : -1)
  // The value of "mais de 10" is out of its words, and the value of "no máximo 10" is in them.
  return kind === 'most' || kind === 'least'
    ? [
        `${act} com ${value}. Esse valor ainda cabe em “${phrase}”.`,
        `Repita com ${next}, sem mudar o resto. Agora o valor sai de “${phrase}”. Compare as duas respostas.`,
      ]
    : [
        `${act} com ${value}. Esse valor ainda não entra em “${phrase}”.`,
        `Repita com ${next}, sem mudar o resto. Agora o valor entra em “${phrase}”. Compare as duas respostas.`,
      ]
}

function rangeOf(text: string, act: string): Limit | undefined {
  const [phrase, open, from, to] = range.exec(text) ?? []
  if (!phrase || !from || !to) return undefined
  // "Entre 3 e 10 letras" writes the unit only once.
  const unit = /^\d+$/.test(from) ? (/^\d+( \p{L}+)$/u.exec(to)?.[1] ?? '') : ''
  const doubt =
    open && !/inclusiv/i.test(text)
      ? ' A regra não diz se as pontas entram. Confirme isso antes de apontar um defeito.'
      : ''
  return {
    phrase,
    steps: [
      `${act} com cada ponta de “${phrase}”: primeiro ${from}, depois ${to}.${doubt}`,
      `Repita com ${beside(from + unit, -1)} e depois com ${beside(to, 1)}, sem mudar o resto. Os dois ficam fora da faixa.`,
    ],
  }
}

/** The first two limits of a rule, in the order in which they were written. */
export function limitsOf(text: string, act: string): Limit[] {
  const between = rangeOf(text, act)
  if (between) return [between]
  const found = patterns
    .flatMap(([kind, pattern]) =>
      [...text.matchAll(pattern)].map(({ 0: phrase, 1: value = '', index }) => ({
        ...{ kind, phrase, value, index, end: index + phrase.length },
      })),
    )
    .filter((item) => isLimit(item.phrase, item.value, text.slice(item.end)))
    .toSorted((a, b) => a.index - b.index || b.end - a.end)
  // "Igual ou superior a 5" also has the words "superior a 5".
  const apart = found.filter(
    (item) => !found.some((it) => it !== item && it.index < item.index && it.end >= item.end),
  )
  return apart
    .slice(0, 2)
    .map(({ kind, phrase, value }) => ({ phrase, steps: stepsOf(kind, phrase, value, act) }))
}
