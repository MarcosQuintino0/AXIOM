/**
 * Reason and steps of a rule, taken only from its words. It never says which control to use, and
 * the expected result is always the rule itself. Without a sign to follow, the guide says so.
 */
import { limitsOf } from './case-guide-limits.js'
import type { Area } from './model.js'

export interface Guide {
  why: string
  steps: string[]
}
interface Context {
  text: string
  /** How the person does the action in this kind of area. */
  act: string
}
interface Topic extends Guide {
  /** The steps already use the condition of the rule. */
  conditional?: boolean
}
type Reader = (context: Context) => Topic | undefined

const words = (source: string) => new RegExp(String.raw`(?<!\p{L})(?:${source})(?!\p{L})`, 'iu')
/** A topic for the rules that have these words. */
const when =
  (source: string, topic: (context: Context, found: string) => Topic): Reader =>
  (context) => {
    const [found] = words(source).exec(context.text) ?? []
    return found ? topic(context, found) : undefined
  }

const condition =
  /(?<!\p{L})(?:(?:quando|enquanto|sempre que|após|depois d[aeo]|when|while|after)|(?<=^|, )(?:se|caso|if|ao(?= \p{L}+r(?!\p{L}))))(?!\p{L})[^,;:.]+/iu
const exception =
  /(?<!\p{L})(?:exceto|(?<=, )salvo|a não ser|com exceção|except|unless)(?!\p{L})[^,;:.]*/iu
/** "Esse saldo" depends on a sentence that came before the rule. */
const reference = /(?<!\p{L})(?:[nd]?ess[ae]s?|this|these|those) (?!casos?(?!\p{L}))\p{L}+/iu

/** Subject of a sentence such as "O apelido deve ter". Only its own words are used. */
const article = '(?:(?:os?|as?|cada|tod[oa]s?(?: [oa]s?)?|the|every|each) )?'
const nameless =
  'só|somente|apenas|nenhuma?|não|se|ao|caso|quando|enquanto|após|depois|sistema|produto|tela|usuári[oa]s?|pessoas?|system|users?|only|when|if'
const subject = new RegExp(
  String.raw`^(?!${article}(?:${nameless})(?!\p{L}))${article}(\p{L}[^,;:.\d]{1,50}?) (?:(?:não|nunca|só|sempre) )?(?:deve|pode|precisa|é|são|tem|têm|aceita|exige|must|cannot|is|are)(?:m|rá)?(?!\p{L})`,
  'iu',
)

const limit: Reader = ({ text, act }) => {
  const limits = limitsOf(text, act)
  const [first] = limits
  return (
    first && {
      why: `Erros de limite aparecem no valor exato e logo ao lado dele. Se “${first.phrase}” for aplicado errado, um caso que está dentro da regra pode ser tratado como se estivesse fora, ou o contrário.`,
      steps: limits.flatMap(({ steps }) => steps),
    }
  )
}

const today = when(
  'data atual|data de hoje|dia atual|(?:data|dia|nascimento|vencimento|prazo)[^.;]* (?:futur[oa]s?|passad[oa]s?|hoje)|current date|in the (?:future|past)',
  ({ act }) => ({
    why: 'A comparação com o dia de hoje pode errar por um dia. Uma data aceita por engano deixa o registro com um prazo ou uma idade sem sentido.',
    steps: [
      'Use três datas, uma por vez: ontem, hoje e amanhã, contando do dia do teste. Mantenha os outros dados iguais.',
      `${act} com cada data. Anote o que aconteceu e compare com a regra.`,
    ],
  }),
)

const dates = when(
  '(?:data|dia|prazo|vencimento|date)[^.;]*?(?:(?:anterior|posterior)(?:es)?(?: ou igua(?:l|is))? (?:a|à|ao)|antes d[aeo]|depois d[aeo]|before|after) [^,;.]+',
  ({ act }, found) => ({
    why: 'Datas fora de ordem quebram prazos e períodos. O mesmo dia merece atenção, porque ali um erro na comparação aparece.',
    steps: [
      `Encontre as duas datas comparadas em “${found}”. Deixe uma fixa.`,
      'Mude só a outra: um dia antes da data fixa, o mesmo dia e um dia depois.',
      `${act} em cada tentativa e compare com a regra.`,
    ],
  }),
)

const formula = when(
  String.raw`soma(?:s|m|r|d[oa]s?)?|subtra\p{L}+|multiplic\p{L}+|dividi\p{L}+|calcul\p{L}+|média d\p{L}+|diferença entre|arredond\p{L}+|\d+(?:,\d+)? ?% (?:sobre|d[aeo]s?|of)|sum of|average|multipl\p{L}+`,
  ({ text, act }) => {
    const rounding = words(String.raw`arredond\p{L}+|casas|round\p{L}*`).test(text)
    const exact = rounding
      ? 'Inclua um caso em que o arredondamento mude o resultado.'
      : 'Prefira uma conta de resultado exato, porque a regra não fala de arredondamento.'
    return {
      why: 'Um cálculo errado mostra um número com aparência normal. Sem refazer a conta por fora, a pessoa confia no valor e decide com ele.',
      steps: [
        `Escolha valores pequenos e diferentes entre si, fáceis de conferir à mão. ${exact}`,
        'Faça a conta da regra fora do sistema e anote o resultado antes de olhar o do produto.',
        `${act} e compare os dois resultados. Depois mude só um dos valores, refaça a conta e compare de novo.`,
      ],
    }
  },
)

const dispensed = String.raw`não (?:é|são|será) obrigatóri[oa]s?|não exigem?|opciona(?:l|is)|not required|optional`
const optional = when(dispensed, ({ act }) => ({
  why: 'Se o produto cobrar algo que a regra dispensa, a pessoa fica parada sem necessidade ou inventa um dado para continuar.',
  steps: [
    'Preencha o restante com dados válidos e deixe de fora só o que a regra dispensa.',
    `${act} e veja se dá para terminar. Repita com esse dado preenchido e compare.`,
  ],
}))

const demanded = when(
  String.raw`(?:[^,;.]+ )?obrigatóri[oa]s?|exigem? [^,;.]+|precisam? (?:de|informar|preencher|escolher|selecionar) [^,;.]+|deve(?:m|rá)? (?:informar|preencher|escolher|selecionar|anexar) [^,;.]+|não pode(?:m|rá)? (?:ficar|ser|estar) (?:vazi[oa]s?|em branco)|is required|are required|mandatory`,
  ({ act }, found) => ({
    why: 'Se a exigência falhar, o trabalho segue incompleto e a falta só aparece para quem precisar dessa informação depois.',
    steps: [
      `Cumpra tudo, menos o que a regra pede em “${found}”. ${act} e anote a resposta.`,
      'Repita com os mesmos dados, agora cumprindo a exigência. A diferença entre as duas tentativas mostra se ela funciona.',
    ],
  }),
)
const required: Reader = (context) =>
  words(dispensed).test(context.text) ? undefined : demanded(context)

const unique = when(
  String.raw`duplic\p{L}+|repetid[oa]s?|não (?:pode(?:m|rá)?|deve(?:m|rá)?) (?:se )?repetir|deve(?:m|rá)? ser únic[oa]s?|únic[oa]s? (?:por|para|em|n[ao])|(?:uma única|só uma|somente uma|apenas uma) vez|unique|duplicate[ds]?|only once`,
  ({ act }) => ({
    why: 'Uma repetição aceita por engano cria registros ou efeitos em dobro. Depois fica difícil saber qual deles vale.',
    steps: [
      `${act} uma vez com um dado que ainda não existe. Anote o que foi criado ou alterado.`,
      'Repita com a mesma informação que a regra não deixa repetir. Mude os outros dados quando for possível.',
      'Busque por essa informação e conte quantos registros ou efeitos existem.',
    ],
  }),
)

const stores =
  'saldos?|estoques?|cotas?|capacidade|vagas|quantidade disponível|limite disponível|balance|stock|quota'
/** Amounts that the rule names, ready to be shown. */
function storesOf(text: string) {
  const found = text.matchAll(new RegExp(words(stores), 'giu'))
  return [...new Set([...found].map(([name]) => `“${name.toLowerCase()}”`))]
}

const limited = words(
  String.raw`respeit\p{L}+|exced\p{L}+|ultrapass\p{L}+|super(?:a|ar|e|ior)|maior(?:es)?|acima|além|dentro d[aeo]|(?:in)?suficiente|negativ[oa]s?|exceeds?|negative`,
)
const available: Reader = ({ text, act }) => {
  const names = storesOf(text)
  const [one, two] = names
  if (!one || !limited.test(text)) return undefined
  const list = names.join(' e ')
  const both = `Prepare duas situações: uma com ${one} menor que ${two ?? ''} e outra ao contrário. Assim você descobre se os dois limites são conferidos.`
  return {
    why: `Se o produto ignorar ${list}, a pessoa pode usar mais do que existe. O erro só aparece depois, quando a conta não fecha.`,
    steps: [
      `Anote ${list} antes de começar.`,
      ...(two ? [both] : []),
      `${act} usando exatamente o disponível${two ? ' no menor dos dois' : ''}. Volte à situação inicial e tente uma quantidade um pouco maior.`,
      `Confira ${list} depois de cada tentativa e compare com o que você anotou.`,
    ],
  }
}

const exclusive = when('(?:só|somente|apenas|only) [^,;.]+', ({ act }, found) => ({
  why: 'Quando uma restrição falha, tudo parece funcionar para quem pode. O problema só aparece ao tentar com quem, ou com o que, deveria ficar de fora.',
  steps: [
    `Prepare uma situação que atenda a “${found}” e outra igual, mudando só o que faz ela não atender.`,
    `${act} nas duas e anote as respostas. Compare cada uma com a regra.`,
  ],
  conditional: true,
}))

const keep = when(
  String.raw`mant[ée]m|manter|mantid[oa]s?|preserv\p{L}+|permanec\p{L}+|continuam?|não (?:deve(?:m|rá)? )?(?:altera|muda|afeta|modifica)[mr]?|unchanged|remains?|keeps?`,
  ({ act }) => ({
    why: 'Uma ação pode dar certo e, sem avisar, mudar algo que deveria ficar como estava. Só a comparação de antes e depois mostra isso.',
    steps: [
      'Anote, antes da ação, tudo o que a regra manda ficar igual.',
      `${act} e veja se algo do que você anotou mudou.`,
    ],
  }),
)

const moves = words(
  String.raw`diminu\p{L}+|aument\p{L}+|reduz\p{L}*|baixa\p{L}*|descont\p{L}+|credit\p{L}+|debit\p{L}+|atualiz\p{L}+|volta[mr]?|devolv\p{L}+|estorn\p{L}+|(?:in|de)creas\p{L}+|update[ds]?`,
)
const movement: Reader = ({ text, act }) => {
  const list = storesOf(text).join(' e ')
  if (!list || !moves.test(text)) return undefined
  return {
    why: `Se a mudança em ${list} faltar ou acontecer duas vezes, as próximas ações partem de um número errado.`,
    steps: [
      `Anote ${list} antes. Use uma quantidade pequena, fácil de reconhecer na conta.`,
      `${act} uma vez. Calcule a diferença entre antes e depois e compare com a quantidade usada e com a regra.`,
    ],
  }
}

const refusal = when(
  String.raw`não (?:pode|poderá|deve|deverá|aceita|permite)m?|nunca|imped\p{L}+|bloque\p{L}+|recus\p{L}+|rejeit\p{L}+|proib\p{L}+|cannot|must not|never|reject\p{L}*|block\p{L}*`,
  ({ act }) => ({
    why: 'Uma mensagem de erro não garante que a ação foi barrada. O produto pode avisar e, mesmo assim, deixar uma mudança para trás.',
    steps: [
      'Anote como o registro está. Prepare a situação que a regra quer evitar, com todo o resto válido.',
      `${act}, ou tente até onde for possível. Anote a resposta ou o ponto em que a ação ficou indisponível.`,
      'Procure o registro de novo e compare com a anotação. Uma diferença mostra que a tentativa teve efeito.',
    ],
  }),
)

const status = when(
  String.raw`(?:muda[mr]?|passa[mr]?|vai|vão|volta[mr]?) (?:a|para) [^,;.]+|fica[mr]? [^,;.]+|changes? to [^,;.]+|becomes? [^,;.]+`,
  ({ act }, found) => ({
    why: 'Um estado errado libera ou esconde os próximos passos do trabalho, mesmo quando a ação parece ter dado certo.',
    steps: [
      `Comece com um registro em um estado diferente do que a regra descreve em “${found}”. Anote esse estado.`,
      `${act} uma vez e compare o estado novo com esse trecho.`,
    ],
  }),
)

const situation: Reader = ({ text, act }) => {
  const [found] = condition.exec(text) ?? []
  if (!found) return undefined
  return {
    why: 'Uma regra com condição pode falhar de dois jeitos: não acontecer quando deveria ou acontecer na hora errada.',
    steps: [
      `Prepare uma situação que cumpra “${found}”. ${act} e anote o que aconteceu.`,
      'Repita sem essa condição, mantendo o resto igual. Se a regra não disser o que esperar aqui, use esta tentativa só para ver se a condição faz diferença.',
    ],
    conditional: true,
  }
}

/** Topics with their own data. A rule can have more than one. */
const specific = [limit, today, dates, formula, optional, required, unique, available]
/** Wider topics. Only the first one is used, when there is nothing specific. */
const wide = [exclusive, keep, movement, refusal, status, situation]

const unknown = ({ act }: Context): Topic => ({
  why: 'Alguém conta com este comportamento para terminar a tarefa. Se ele mudar sem aviso, a pessoa pode seguir em frente sem perceber que o resultado saiu diferente.',
  steps: [
    'Roteiro sugerido, a detalhar: a regra não traz valor, limite nem condição para montar passos exatos. Escolha uma situação de uso em que ela se aplica.',
    `Anote o que aparece antes. ${act}, mudando só o que tem relação com a regra, e anote o que aparece depois.`,
    'Leia a regra por partes e marque o que você conseguiu ver e o que não conseguiu. O que faltar precisa de mais detalhe antes de automatizar.',
  ],
})

function topicsOf(context: Context): [Topic, ...Topic[]] {
  const [first, second] = specific.flatMap((read) => read(context) ?? [])
  if (first) return second ? [first, second] : [first]
  for (const read of wide) {
    const topic = read(context)
    if (topic) return [topic]
  }
  return [unknown(context)]
}

/** What to look for, the condition of the rule and the words that need its source. */
function preparation(text: string, topics: readonly Topic[]) {
  const [state] = condition.exec(text) ?? []
  const [cited] = reference.exec(text) ?? []
  const [, about] = subject.exec(text) ?? []
  const used = topics.some(({ conditional }) => conditional)
  return [
    ...(about ? [`Encontre o que a regra chama de “${about}”.`] : []),
    ...(state && !used ? [`Deixe valendo esta condição: “${state}”.`] : []),
    ...(cited
      ? [`A regra cita “${cited}”, que depende do texto em volta. Leia o trecho na fonte antes.`]
      : []),
  ]
}

function opening(area: Area | undefined) {
  if (!area?.path) return 'Escolha onde a regra acontece. A fonte não informa a tela ou a operação.'
  return area.layer === 'backend'
    ? `Prepare um pedido válido para ${area.detail}, com dados sintéticos.`
    : `Abra ${area.name} (${area.detail}) e separe dados sintéticos para o teste.`
}

function closing(area: Area | undefined) {
  if (area?.layer !== 'backend')
    return 'Recarregue a tela, volte ao mesmo registro e compare com o resultado esperado.'
  const action =
    area.method === 'GET' ? 'Leia os campos da resposta' : 'Consulte o registro de novo'
  return `${action} e compare com o resultado esperado. O código de sucesso, sozinho, não basta.`
}

/** A combined filter needs two controls: one row for each partially matching selection. */
function filterGuide(area: Area | undefined, text: string): Guide | undefined {
  if (!area?.path || area.layer !== 'frontend') return
  const pair =
    /^Ao filtrar por ([\p{L}\d -]{1,36}) e ([\p{L}\d -]{1,36}), .+ (?:só|apenas|somente) (?:dessa|desta) seleção[.!]?$/iu.exec(
      text,
    )
  if (!pair) return
  const [, first, second] = pair
  return {
    why: `Se um dos filtros for ignorado, a tela pode misturar resultados de outra seleção. Conferir só o primeiro registro não revela essa mistura.`,
    steps: [
      opening(area),
      `Escolha uma combinação de ${first} e ${second} com resultado conhecido. Anote o que deve aparecer.`,
      `Separe mais dois registros. No primeiro, mude apenas o campo ${first}. No segundo, mude apenas o campo ${second}.`,
      'Aplique os dois filtros juntos. Confira o resultado anotado e veja se os dois registros que combinam com apenas um filtro ficaram de fora.',
      'Altere um filtro por vez e confira se a lista acompanha cada nova seleção.',
    ],
  }
}

/** Why a rule matters and how to check it by hand, in the kind of area where it happens. */
export function guideFor(area: Area | undefined, rule: string): Guide {
  const text = rule.normalize('NFC').replaceAll(/\s+/g, ' ').trim()
  const filter = filterGuide(area, text)
  if (filter) return filter
  const act = area?.layer === 'backend' ? 'Envie o pedido' : 'Faça a ação'
  const topics = topicsOf({ text, act })
  const [except] = exception.exec(text) ?? []
  const steps = [
    [opening(area), ...preparation(text, topics)].join(' '),
    ...topics.flatMap((topic) => topic.steps),
    ...(except ? [`Repita com a exceção da regra: “${except.trim()}”. Compare as respostas.`] : []),
    closing(area),
  ]
  return { why: topics[0].why, steps }
}
