/** The plan and the opinion that the investigator writes. Everything here is validated, not trusted. */
import { isRecord } from '../../../contracts/record.js'
import type { Reach } from './reach.js'

export interface PlanItem {
  /**
   * `E1` is asked by the request and `Q1` may have been broken. AXIOM adds `J1`, which is asked of every
   * request of its kind, `R1`, which came from a rule, and `G1`, which came from a saved test.
   */
  id: string
  text: string
}
/**
 * A ticket and a check before a release are approved or refused. In the second one nobody complained,
 * so what was already wrong does not stop the release. A search and a question are answered.
 */
export type Kind = 'chamado' | 'conferencia' | 'busca' | 'pergunta'
export interface Plan {
  kind: Kind
  understood: string
  items: PlanItem[]
}
export type Verdict = 'aprovar' | 'reprovar' | 'responder' | 'inconclusivo'
/** One check of one test. Without a name it means the whole test. */
export interface Proof {
  test: string
  check: string
}
/** Where the proof of an item is. AXIOM reads there whether it passed. */
export interface Answer {
  proofs: Proof[]
  /** Why there is no proof, or empty. */
  skipped: '' | 'nao-testado' | 'nao-se-aplica'
  note: string
}
export interface Accusation {
  title: string
  effect: string
  rule: string
  /** File where the rule is written, when there is one. */
  source: string
  /** The first one always names a check, which becomes the evidence. */
  proofs: [Proof, ...Proof[]]
}
export interface Opinion {
  verdict: Verdict
  summary: string
  answers: Record<string, Answer>
  defects: Accusation[]
  /** It harms somebody, but a rule older than the delivery says that it is so. A person decides. */
  cautions: Accusation[]
  /** Explanation of each difference, by `test#step`. */
  differences: Record<string, string>
  /** Which test goes through each changed file or folder, or why none does. */
  changes: Record<string, string>
  /** Answers to the doubts of AXIOM, by their key. */
  doubts: Record<string, string>
  /** Tests that prove nothing, with the reason. */
  discarded: Record<string, string>
  untested: string[]
}

/** Whether there is a delivery to approve or to refuse. */
export const judges = (kind: Kind | undefined) => kind === 'chamado' || kind === 'conferencia'

/** A new option is usually tested alone, and it breaks together with what was already there. */
const ofDeliveries = [
  'O que é novo junto com os outros campos que a mesma ação já aceitava, no mesmo pedido, em cada caso ou destino que o pedido cita e não só no mais simples: todos são gravados e voltam na leitura',
  'O que é novo em um dado que não está no estado comum: já concluído, vazio, repetido ou sem o padrão',
  'O que é novo em outra ordem, duas vezes seguidas ou com vários itens de uma vez',
]
/** A search has no change to follow, so these say where a screen that looks fine usually breaks. */
const ofSearches = [
  'Cada campo com texto difícil, relido depois de salvar: acento, aspas, < e &, só espaços, muito longo e vazio',
  'O que a tela mostra e oferece bate com o que o sistema aceita, em cada situação do dado: botões, avisos, indicadores, contagens e totais',
  'A mesma coisa duas vezes: salvar de novo sem mudar nada, item ou pessoa repetida em duas listas, pedido enviado outra vez',
  'Voltar atrás: desfazer, cancelar, excluir e reabrir, e o que dependia disso',
  'As bordas: começo e fim exatos, valor quebrado, zero, máximo, virada do dia, da semana e do mês',
  'Quem pode e quem não pode fazer cada ação, pela tela e pelo serviço',
]

/** Whether the delivery has to meet this item, so that a failure of it refuses the delivery. */
export const isDemand = (kind: Kind | undefined, id: string) =>
  kind === 'chamado' && id.startsWith('E')
    ? true
    : judges(kind) && ofDeliveries.some((_, index) => id === `J${index + 1}`)

const shownPlaces = 8

/** What AXIOM asks besides the plan. Left to memory, the investigator asks it in some requests only. */
export function standing(
  kind: Kind,
  reaches: readonly Pick<Reach, 'file' | 'names'>[],
): PlanItem[] {
  const places = reaches
    .slice(0, shownPlaces)
    .map(({ file, names }) => `${names.join(', ')} em ${file.split('/').at(-1)}`)
  const more = reaches.length - places.length
  if (more > 0) places.push(`e mais ${more} arquivos da lista do ambiente`)
  const further = `O que não mudou no código e recebe um valor calculado de outro jeito: para cada conta que usa o valor, o caso em que o antigo e o novo mais se afastam, e o que deixa de aparecer ou de ser aceito nele: ${places.join('; ')}`
  const questions = judges(kind)
    ? [...ofDeliveries, ...(places.length ? [further] : [])]
    : kind === 'busca'
      ? ofSearches
      : []
  return questions.map((text, index) => ({ id: `J${index + 1}`, text }))
}

const kinds: ReadonlySet<string> = new Set(['chamado', 'conferencia', 'busca', 'pergunta'])
const verdicts: ReadonlySet<string> = new Set(['aprovar', 'reprovar', 'responder', 'inconclusivo'])
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const list = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : value === undefined ? [] : [value]
const texts = (value: unknown) => list(value).map(text).filter(Boolean)
const reasons = (value: unknown) =>
  Object.fromEntries(
    Object.entries(isRecord(value) ? value : {})
      .map(([key, why]) => [key.trim(), text(why)] as const)
      .filter(([, why]) => why),
  )

/** Read the plan. An error says how to write it. */
export function readPlan(value: unknown): Plan {
  if (!isRecord(value)) throw new Error('O plano precisa ser um objeto JSON.')
  const kind = text(value.tipo)
  const understood = text(value.entendi)
  const requires = texts(value.exige).map((it, index) => ({ id: `E${index + 1}`, text: it }))
  const risks = texts(value.pode_quebrar).map((it, index) => ({ id: `Q${index + 1}`, text: it }))
  if (!kinds.has(kind)) throw new Error(`Falta "tipo": ${[...kinds].join(', ')}.`)
  if (!understood) throw new Error('Falta "entendi": uma frase com o que você entendeu do pedido.')
  if (!requires.length) throw new Error('Falta "exige": a lista do que o pedido exige.')
  // type rationale: the set above holds exactly the members of the union.
  return { kind: kind as Kind, understood, items: [...requires, ...risks] }
}

/** `a: the name stays` is one check, and `a` is the whole test. */
function proof(value: string): Proof {
  const [test = '', check = ''] = value.split(/:(.*)/s)
  return { test: test.trim().replace(/\.mjs$/, ''), check: check.trim() }
}

function answer(value: unknown): Answer {
  const data = isRecord(value) ? value : {}
  const proofs = texts(data.provas).map(proof)
  const situation = text(data.situacao)
  const skipped = situation === 'nao-testado' || situation === 'nao-se-aplica' ? situation : ''
  return { proofs, skipped: proofs.length ? '' : skipped, note: text(data.nota) }
}

function accusation(value: unknown): Accusation {
  const data = isRecord(value) ? value : {}
  const title = text(data.titulo)
  const [first, ...others] = texts(data.provas).map(proof)
  if (!title || !first?.check)
    throw new Error(
      'Cada defeito precisa de "titulo" e de "provas", e a primeira prova é "teste: nome usado em ver".',
    )
  return {
    title,
    effect: text(data.efeito),
    rule: text(data.regra),
    source: text(data.arquivo),
    proofs: [first, ...others],
  }
}

const stepsIn = (part: string) => {
  // A step that only the previous version has comes as `anterior-2`.
  if (!/^\d+(?:-\d+)?$/.test(part)) return [part]
  const [from = 0, to = from] = part.split('-').map(Number)
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => String(from + index))
}

/** `a#3`, `a#3,5` and `a#3-9` explain one or more steps of the test `a`. */
function explanations(value: unknown) {
  const all = Object.entries(reasons(value)).flatMap(([key, why]) => {
    const [test = '', steps = ''] = key.split('#')
    return steps
      .split(',')
      .flatMap((part) => stepsIn(part.trim()).map((step) => [`${test}#${step}`, why]))
  })
  // type rationale: every value comes from `reasons`, which only keeps texts.
  return Object.fromEntries(all) as Record<string, string>
}

/** Read the opinion. An error says how to write it. */
export function readOpinion(value: unknown): Opinion {
  if (!isRecord(value)) throw new Error('O parecer precisa ser um objeto JSON.')
  const verdict = text(value.veredito)
  const summary = text(value.resumo)
  if (!verdicts.has(verdict)) throw new Error(`"veredito" precisa ser ${[...verdicts].join(', ')}.`)
  if (!summary) throw new Error('Falta "resumo": a conclusão para quem vai decidir.')
  const answers = isRecord(value.itens) ? value.itens : {}
  return {
    // type rationale: the set above holds exactly the members of the union.
    verdict: verdict as Verdict,
    summary,
    answers: Object.fromEntries(
      Object.entries(answers).map(([id, item]) => [id.trim().toUpperCase(), answer(item)]),
    ),
    defects: list(value.defeitos).map(accusation),
    cautions: list(value.atencao).map(accusation),
    differences: explanations(value.diferencas),
    changes: reasons(value.mudancas),
    doubts: reasons(value.duvidas),
    discarded: reasons(value.descartados),
    untested: texts(value.nao_testado),
  }
}
