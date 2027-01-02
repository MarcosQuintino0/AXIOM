/** The opinion that the investigator writes. Everything here is validated, not trusted. */
import { isRecord } from '../../../contracts/record.js'

/**
 * The three kinds of request, each one with its skill. A ticket or a delivery is approved or refused.
 * A search for defects and a question are answered.
 */
export type Kind = 'chamado' | 'procura' | 'pergunta'
export type Verdict = 'aprovar' | 'reprovar' | 'responder' | 'inconclusivo'
/** One check of one test. Without a name it means the whole test. */
export interface Proof {
  test: string
  check: string
}
/** Something that the request asks for. AXIOM reads in the record whether it works. */
export interface Demand {
  text: string
  proofs: Proof[]
  /** Why there is no proof, or anything else that a person has to know. */
  note: string
}
export interface Accusation {
  title: string
  effect: string
  rule: string
  /** File where the rule is written, when there is one. */
  source: string
  /** The common use stopped, data is lost or wrong, or somebody does what is not allowed. */
  serious: boolean
  /** The first one always names a check, which becomes the evidence. */
  proofs: [Proof, ...Proof[]]
}
/** A problem that was seen and that no test proves yet. */
export interface Suspicion {
  title: string
  why: string
  /** Why it has no proof. Without a reason, the suspicion still waits for a test. */
  blocked: string
}
/** How far a place was tested. It is the choice of the investigator, and a person reads the reason. */
export interface Depth {
  deep: boolean
  why: string
}
/** A place that the delivery changed, or that uses what it changed. */
export interface Affected {
  where: string
  depth?: Depth | undefined
  /** Files of this place. One that ends with a bar is a whole folder. */
  files: string[]
  proofs: Proof[]
  /** What the code shows, when no test goes through it or when the change does not appear there. */
  note: string
}
export interface Opinion {
  kind: Kind
  understood: string
  verdict: Verdict
  summary: string
  demands: Demand[]
  affected: Affected[]
  defects: Accusation[]
  /** It harms somebody, but a rule older than the delivery says that it is so. A person decides. */
  cautions: Accusation[]
  suspicions: Suspicion[]
  /** Why something that is gone is right, by `test#step`, and the answers to the doubts of AXIOM. */
  explanations: Record<string, string>
  /** Tests that prove nothing, with the reason. */
  discarded: Record<string, string>
  untested: string[]
}

/** Whether there is a delivery to approve or to refuse. */
export const judges = (kind: Kind | undefined) => kind === 'chamado'

const kinds: ReadonlySet<string> = new Set(['chamado', 'procura', 'pergunta'])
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

/** `a: the name stays` is one check, and `a` is the whole test. */
function proof(value: string): Proof {
  const [test = '', check = ''] = value.split(/:(.*)/s)
  return { test: test.trim().replace(/\.mjs$/, ''), check: check.trim() }
}

function demand(value: unknown): Demand {
  const data = isRecord(value) ? value : { exige: value }
  const asked = text(data.exige)
  if (!asked) throw new Error('Cada item de "pedido" precisa de "exige": o que foi pedido.')
  return { text: asked, proofs: texts(data.provas).map(proof), note: text(data.nota) }
}

/** `fundo` and the reason. Anything else is not a choice, and the review asks for it. */
function depthOf(data: Record<string, unknown>): Depth | undefined {
  const [depth, why] = [text(data.profundidade), text(data.porque)]
  return (depth === 'raso' || depth === 'fundo') && why
    ? { deep: depth === 'fundo', why }
    : undefined
}

function affected(value: unknown): Affected {
  const data = isRecord(value) ? value : { onde: value }
  const where = text(data.onde)
  if (!where)
    throw new Error(
      'Cada item de "alcance" precisa de "onde": o lugar que mudou ou que usa a mudança.',
    )
  const proofs = texts(data.provas).map(proof)
  const depth = depthOf(data)
  return { where, depth, files: texts(data.arquivos), proofs, note: text(data.nota) }
}

/** An accusation says how much it hurts and which rule it breaks, because a person decides by both. */
function weightOf(title: string, data: Record<string, unknown>) {
  const [weight, rule] = [text(data.gravidade), text(data.regra)]
  if (weight !== 'grave' && weight !== 'leve')
    throw new Error(`"${title}" precisa de "gravidade": grave ou leve.`)
  if (!rule)
    throw new Error(
      `"${title}" precisa de "regra": a frase do pedido, do Acervo, da documentação ou do produto que ele contraria. Se não existe, escreva "sem regra escrita".`,
    )
  return { serious: weight === 'grave', rule }
}

function accusation(value: unknown): Accusation {
  const data = isRecord(value) ? value : {}
  const title = text(data.titulo)
  const [first, ...others] = texts(data.provas).map(proof)
  if (!title || !first?.check)
    throw new Error(
      'Cada defeito precisa de "titulo" e de "provas", e a primeira prova é "teste: nome usado em ver". Sem prova, é suspeita.',
    )
  return {
    title,
    effect: text(data.efeito),
    ...weightOf(title, data),
    source: text(data.arquivo),
    proofs: [first, ...others],
  }
}

function suspicion(value: unknown): Suspicion {
  const data = isRecord(value) ? value : { titulo: value }
  const title = text(data.titulo)
  if (!title) throw new Error('Cada suspeita precisa de "titulo" e de "motivo".')
  return { title, why: text(data.motivo), blocked: text(data.impediu) }
}

const stepsIn = (part: string) => {
  if (!/^\d+(?:-\d+)?$/.test(part)) return [part]
  const [from = 0, to = from] = part.split('-').map(Number)
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => String(from + index))
}

/** Every step that a key names: `a#3`, `a#3-9` and `a#3,5 b#2`. Any other key stays as it is. */
function stepKeys(key: string) {
  if (!key.includes('#')) return [key]
  let test = ''
  return key
    .split(/[;,\s]+/)
    .filter(Boolean)
    .flatMap((part) => {
      if (part.includes('#')) test = part.split('#')[0] ?? ''
      return stepsIn(part.slice(part.indexOf('#') + 1)).map((step) => `${test}#${step}`)
    })
}

/** The reason of each step, even when one key names many of them. */
const explanations = (value: unknown) =>
  Object.fromEntries(
    Object.entries(reasons(value)).flatMap(([key, why]) =>
      stepKeys(key).map((step) => [step, why] as const),
    ),
  )

/** Read the opinion. An error says how to write it. */
export function readOpinion(value: unknown): Opinion {
  if (!isRecord(value)) throw new Error('O parecer precisa ser um objeto JSON.')
  const kind = text(value.tipo)
  const understood = text(value.entendi)
  const verdict = text(value.veredito)
  const summary = text(value.resumo)
  if (!kinds.has(kind)) throw new Error(`"tipo" precisa ser ${[...kinds].join(', ')}.`)
  if (!understood) throw new Error('Falta "entendi": uma frase com o que você entendeu do pedido.')
  if (!verdicts.has(verdict)) throw new Error(`"veredito" precisa ser ${[...verdicts].join(', ')}.`)
  if (!summary) throw new Error('Falta "resumo": a conclusão para quem vai decidir.')
  return {
    // type rationale: the set above holds exactly the members of the union.
    kind: kind as Kind,
    // type rationale: the set above holds exactly the members of the union.
    verdict: verdict as Verdict,
    understood,
    summary,
    demands: list(value.pedido).map(demand),
    affected: list(value.alcance).map(affected),
    defects: list(value.defeitos).map(accusation),
    cautions: list(value.atencao).map(accusation),
    suspicions: list(value.suspeitas).map(suspicion),
    explanations: explanations(value.explicacoes),
    discarded: reasons(value.descartados),
    untested: texts(value.nao_testado),
  }
}
