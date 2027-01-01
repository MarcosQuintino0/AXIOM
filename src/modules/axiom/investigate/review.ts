/**
 * Confronts the opinion with what really ran. The investigator concludes, and the record decides. It
 * asks for the proof of what is accused and of what sustains the verdict, and for a reason only when
 * something is gone or a failure left. What merely changed is shown to the investigator by the test.
 */
import { isDeepStrictEqual } from 'node:util'

import type { Ran } from './bench.js'
import type { Difference } from './compare.js'
import type { Check } from './kit.js'
import { type Accusation, type Demand, judges, type Opinion, type Proof } from './opinion.js'

export interface TestResult {
  id: string
  title: string
  /** Undefined when there is no previous version to compare. */
  before: Ran | undefined
  after: Ran
  differences: Difference[]
  /** It came from another investigation, so only what it shows as new asks for an answer. */
  saved?: boolean
  /** Checks that change from one run to the next, and whether the previous version also failed. */
  unsteady?: ReadonlyMap<string, boolean>
}
export type Results = ReadonlyMap<string, TestResult>
/** Born in this delivery, older than it, or without a previous version to tell. */
export type Origin = 'entrega' | 'antes' | 'mudou' | 'indeterminada'
export type Situation = 'provado' | 'falhou' | 'nao-testado'

export interface Case {
  results: Results
  opinion: Opinion
  /** Checks that already failed in the delivered version, in each earlier run of a test. */
  failed: ReadonlyMap<string, readonly Check[]>
  /** What failed or stopped and then passed with the same file. */
  unstable: ReadonlyMap<string, readonly string[]>
  /** Whether a sentence was already written in this file before the delivery. */
  written: (file: string, sentence: string) => boolean
}

/** Checks with one name. A test that repeats an action looks at the same thing many times. */
export const named = (ran: Ran | undefined, name: string) =>
  (ran?.checks ?? []).filter((check) => check.name === name)
/** The checks that failed in the delivered version. */
export const failures = ({ after }: Pick<TestResult, 'after'>) =>
  after.checks.filter(({ passed }) => !passed)
/** The same look at the same thing in the previous version. */
export const twin = ({ before, after }: TestResult, check: Check): Check | undefined =>
  named(before, check.name)[named(after, check.name).indexOf(check)]
/** What passed in the previous version and fails now. */
export const regressions = (result: TestResult) =>
  failures(result).filter((check) => twin(result, check)?.passed)

/** The checks that one proof names. */
function matched({ test, check }: Proof, results: Results): Check[] {
  const after = results.get(test)?.after
  return check ? named(after, check) : (after?.checks ?? [])
}
/** Every check that one accusation shows failing, with its test. */
export const failedIn = ({ proofs }: Pick<Accusation, 'proofs'>, results: Results) =>
  proofs.flatMap((proof) =>
    matched(proof, results)
      .filter(({ passed }) => !passed)
      .map((check) => ({ result: results.get(proof.test)!, check })),
  )

/** AXIOM reads the record. The investigator only says where to look. */
export function situationOf({ proofs }: Demand, results: Results): Situation {
  const checks = proofs.flatMap((proof) => matched(proof, results))
  if (!checks.length) return 'nao-testado'
  return checks.every(({ passed }) => passed) ? 'provado' : 'falhou'
}

const fixed = (result: TestResult, check: Check) =>
  check.passed && twin(result, check)?.passed === false
const isAbsent = ({ got }: Check) => got === null || got === undefined
/** Whether the test goes through something that did not exist in the previous version. */
const meetsNew = (result: TestResult) =>
  result.after.checks.some((check) => fixed(result, check) && isAbsent(twin(result, check)!))

function checkOrigin(result: TestResult, now: Check): Origin {
  const failedBefore = result.unsteady?.get(now.name)
  // What only happens sometimes may have passed by luck, so one pass proves no regression.
  if (failedBefore !== undefined) return failedBefore ? 'antes' : 'indeterminada'
  const old = twin(result, now)
  if (!old) return 'indeterminada'
  if (old.passed) return 'entrega'
  const same = isDeepStrictEqual(old.got, now.got)
  // Nothing in the previous version may only mean that what is tested did not exist there.
  if (isAbsent(old) && (!same || meetsNew(result))) return 'indeterminada'
  return same ? 'antes' : 'mudou'
}

/**
 * Old means the same wrong result in both versions. Another wrong result only says that it changed.
 * One new failure among the proofs is enough, so that a regression never hides behind an old defect.
 */
export function originOf(accusation: Pick<Accusation, 'proofs'>, results: Results): Origin {
  const found = new Set(
    failedIn(accusation, results).map(({ result, check }) => checkOrigin(result, check)),
  )
  const worst: Origin[] = ['entrega', 'indeterminada', 'mudou', 'antes']
  return worst.find((origin) => found.has(origin)) ?? 'indeterminada'
}

/** The problem of the request was shown when a check that failed before passes now. */
export const reproduced = (results: Results) =>
  [...results.values()].some(
    (result) => !result.saved && result.after.checks.some((check) => fixed(result, check)),
  )

/** It works now, and nothing shows that it did not work before. */
export const alreadyWorked = ({ proofs }: Demand, results: Results) =>
  proofs.some(({ test }) => results.get(test)?.before) &&
  !proofs.some((proof) =>
    matched(proof, results).some((check) => fixed(results.get(proof.test)!, check)),
  )

/** Whether the defect is a failure of what the ticket asks for or of what the delivery promises. */
export function isAsked(
  { proofs }: Pick<Accusation, 'proofs'>,
  { opinion, results }: Pick<Case, 'opinion' | 'results'>,
) {
  if (!judges(opinion.kind)) return false
  const asked = opinion.demands.flatMap((demand) => demand.proofs)
  const demanded = new Set(asked.flatMap((proof) => matched(proof, results)))
  return failedIn({ proofs }, results).some(({ check }) => demanded.has(check))
}

/** What stops a proof from proving anything. */
function unfit({ test, check }: Proof, { results, opinion }: Case) {
  const found = results.get(test)
  if (!found) return `o teste ${test} não rodou`
  if (opinion.discarded[test]) return `o teste ${test} está em descartados`
  if (found.after.error) return `o teste ${test} parou antes do fim, então não prova nada`
  if (!found.after.checks.length) return `o teste ${test} não tem nenhuma verificação com \`ver\``
  return check && !named(found.after, check).length
    ? `não existe a verificação "${check}" em ${test}`
    : ''
}

function demandProblems(work: Case) {
  const { kind, demands } = work.opinion
  if (kind === 'chamado' && !demands.length)
    return ['Falta "pedido": uma linha para cada coisa que o chamado pede, com as provas']
  return demands.flatMap((demand) => {
    const { text, proofs, note } = demand
    if (!proofs.length)
      return note ? [] : [`"${text}" está sem prova. Teste ou diga em "nota" por que não há como`]
    return proofs
      .map((proof) => unfit(proof, work))
      .filter(Boolean)
      .map((why) => `"${text}": ${why}`)
  })
}

const accusationProblems = ({ title, proofs }: Accusation, work: Case) =>
  proofs.flatMap((proof) => {
    const why = unfit(proof, work)
    if (why) return [`"${title}": ${why}`]
    if (matched(proof, work.results).some(({ passed }) => !passed)) return []
    return [
      `"${title}": ${proof.check ? `"${proof.check}" passou` : `nada falhou em ${proof.test}`} na entregue. Em "provas" de um defeito entra só o que falhou nela`,
    ]
  })

/** Only a rule older than the delivery turns a loss into something that the product chose. */
function cautionProblems({ title, rule, source }: Accusation, { written }: Case) {
  if (rule && source && written(source, rule)) return []
  return [
    `"${title}" está em atencao, mas a regra não foi achada na versão anterior. Ponha em "arquivo" o caminho e copie em "regra" a frase exata. Sem regra escrita antes da entrega, é defeito`,
  ]
}

const quoted = (checks: readonly Check[]) =>
  [...new Set(checks.map(({ name }) => `"${name}"`))].join(', ')
const repair =
  'Se o teste está errado, corrija e rode de novo, ou ponha em "descartados" com o motivo'
const accused = ({ defects, cautions }: Opinion) => [...defects, ...cautions]

/** A test of another investigation may be too old for this version, and that is not news. */
function stopped({ id, before, after, saved }: TestResult) {
  if (!after.error || (saved && (!before || before.error))) return []
  return [`${id} parou antes do fim (${after.error.slice(0, 200)}). ${repair}`]
}

/** A failure that nobody mentions is either a defect or a wrong test. */
function looseFailures({ results, opinion }: Case) {
  const proofs = accused(opinion).flatMap((it) => it.proofs)
  return [...results.values()].flatMap((result) => {
    const { id, after, saved } = result
    if (opinion.discarded[id]) return []
    if (after.error) return stopped(result)
    const own = proofs.filter(({ test }) => test === id)
    if (own.some(({ check }) => !check)) return []
    const failed = saved ? regressions(result) : failures(result)
    const open = failed.filter(({ name }) => !own.some(({ check }) => check === name))
    if (!open.length) return []
    return [
      `Falhou em ${id} na entregue e não está nas provas de nenhum defeito: ${quoted(open)}. ${repair}`,
    ]
  })
}

/** Checks of one test that failed earlier and that its last run no longer asks in the same way. */
export const goneFrom = (after: Ran | undefined, failed: readonly Check[]) =>
  failed.filter(
    ({ name, wanted }) =>
      !named(after, name).some((check) => isDeepStrictEqual(check.wanted, wanted)),
  )

/** A failure may leave because the test was wrong, but never in silence. */
const droppedFailures = ({ failed, opinion, results }: Case) =>
  [...failed].flatMap(([id, checks]) => {
    const after = results.get(id)?.after
    const gone = goneFrom(after, checks)
    if (!gone.length || opinion.discarded[id] || opinion.explanations[`sumiu ${id}`]) return []
    const how = after
      ? 'depois saiu do arquivo ou mudou o valor esperado. Diga'
      : 'não rodou de novo depois do último `ambiente`. Rode outra vez ou diga'
    return [
      `Em ${id}, ${quoted(gone)} falhou na entregue e ${how} por quê em "explicacoes", na chave "sumiu ${id}"`,
    ]
  })

/** The same file that failed and then passed met something that does not always happen. */
const unstableProblems = ({ unstable, opinion }: Case) =>
  [...unstable].flatMap(([id, events]) => {
    if (opinion.discarded[id] || opinion.explanations[`instavel ${id}`]) return []
    return [
      `Em ${id}, ${events.join(' e ')} na entregue, e o mesmo arquivo também passou. Pode ser um defeito que só aparece às vezes: ache a condição que o causa, ou diga por quê em "explicacoes", na chave "instavel ${id}"`,
    ]
  })

/** Whether the investigator says that what is gone is the defect itself. */
export const isBlamed = (why = '') =>
  /^defeito\b(?! (?:antigo )?(?:corrigido|resolvido)(?!.*\bparte\b))/i.test(why)

/** Tests whose loss is already told by an accusation that is not older than the delivery. */
export function toldTests({ opinion, results }: Pick<Case, 'opinion' | 'results'>) {
  const fresh = accused(opinion).filter((it) => originOf(it, results) !== 'antes')
  return new Set(fresh.flatMap(({ proofs }) => proofs.map(({ test }) => test)))
}

/** What left, without the place in the answer, so that one reason serves every screen that shows it. */
function lossKind(lost: readonly string[]) {
  const sizes = / tinha \d+ e ficou com \d+/
  const items = lost.filter((line) => !sizes.test(line))
  return (items.length ? items : lost)
    .map((line) => {
      const [, path = '', rest = ''] =
        /^(\S*)(.*?)(?: \(e mais \d+ do mesmo tipo\))?$/s.exec(line) ?? []
      return (path.endsWith(']') ? '' : (path.split('.').at(-1) ?? '')) + rest
    })
    .join('; ')
}

/** `a#3,5 b#2`, in the same way that the opinion may name many steps. */
function keysText(keys: readonly (readonly [string, string])[]) {
  const byTest = Map.groupBy(keys, ([id]) => id)
  return [...byTest].map(([id, all]) => `${id}#${all.map(([, step]) => step).join(',')}`).join(' ')
}

/** Something that the previous version had and this one does not have. Equal losses are one line. */
function lossProblems(work: Case) {
  const { results, opinion } = work
  const told = toldTests(work)
  const found = new Map<string, { text: string; keys: [string, string][] }>()
  for (const { id, differences } of results.values()) {
    if (opinion.discarded[id] || told.has(id)) continue
    for (const { step, label, lost } of differences) {
      const why = opinion.explanations[`${id}#${step}`]
      if (!lost.length || (why && !isBlamed(why))) continue
      const kind = lossKind(lost)
      const same = found.get(kind) ?? { text: `${label}: ${lost.join('; ')}`, keys: [] }
      same.keys.push([id, step])
      found.set(kind, same)
    }
  }
  if (!found.size) return []
  const lines = [...found.values()].map(({ text, keys }) => `  "${keysText(keys)}" ${text}`)
  return [
    `A versão anterior tinha isto e a entregue não tem. Se quem usa perdeu algo que funcionava, é defeito novo, mesmo que um caso parecido já falhasse: acuse com a prova desse teste e com o valor que mudou. Se o pedido ou uma regra manda, diga qual em "explicacoes", com a chave entre aspas:\n${lines.join('\n')}`,
  ]
}

/** A delivery is approved only with every demand proved. */
const approvalProblems = ({ results, opinion: { demands } }: Case) =>
  demands.flatMap((demand) => {
    const situation = situationOf(demand, results)
    if (situation === 'provado') return []
    return [
      `Aprovar exige "${demand.text}" provado, e ele está como ${situation}. Se só parte do teste prova isso, cite "teste: verificação"`,
    ]
  })

/** What the evidence supports, when it is not what the opinion says. */
function verdictProblems(work: Case) {
  const { kind, verdict, discarded } = work.opinion
  if (verdict === 'inconclusivo') return []
  if (judges(kind))
    return verdict === 'responder'
      ? ['Em chamado e liberação, o veredito é aprovar, reprovar ou inconclusivo']
      : deliveryProblems(work)
  if (verdict !== 'responder')
    return ['Busca e pergunta não têm entrega para aprovar ou reprovar: o veredito é responder']
  const tested = [...work.results.values()].some(
    ({ id, after, saved }) => !saved && !discarded[id] && !after.error && after.checks.length,
  )
  return tested
    ? []
    : ['Nenhum teste seu verificou nada com `ver`, então o veredito é inconclusivo']
}

/** A delivery is refused by a new defect or by something asked that it does not do. */
function deliveryProblems(work: Case) {
  const { results, opinion } = work
  const { verdict, defects } = opinion
  const origins = defects.map((it) => ({
    title: it.title,
    asked: isAsked(it, work),
    origin: originOf(it, results),
  }))
  const sure = origins.find(({ asked, origin }) => asked || origin === 'entrega')
  const unknown = origins.find(({ origin }) => origin === 'indeterminada')
  // What was wrong and is wrong in another way may have become worse, and only then it rejects.
  const changed = origins.some(({ origin }) => origin === 'mudou')
  if (verdict !== 'reprovar' && sure)
    return [
      `"${sure.title}" tem prova de algo novo ou do próprio pedido, então o veredito é reprovar. Se as provas misturam uma causa antiga com uma nova, separe em dois defeitos`,
    ]
  if (verdict === 'reprovar' && !sure && !unknown && !changed)
    return [
      'Nenhum defeito novo nem pedido não atendido está provado, então reprovar não se sustenta. Defeito antigo que o pedido não cita não reprova',
    ]
  if (verdict !== 'aprovar') return []
  if (unknown)
    return [
      `"${unknown.title}" não tem com o que comparar na anterior, porque o que o teste usa pode nem existir lá. Aprovar não se sustenta. Se o defeito é antigo, mostre em um teste que só use o que já existia`,
    ]
  return approvalProblems(work)
}

function reproductionDoubts({ results, opinion }: Case) {
  const compared = [...results.values()].some(({ before }) => before)
  const settled =
    opinion.kind !== 'chamado' || opinion.verdict !== 'aprovar' || !compared || reproduced(results)
  if (settled || opinion.explanations.reproducao) return []
  return [
    'Nenhuma verificação falhou na anterior e passou na entregue, então você não mostrou o problema do pedido. Reveja a condição e a entrega escolhida. Se o pedido não muda nada que dê para ver, explique em "explicacoes", na chave "reproducao"',
  ]
}

/** Everything that the record does not support, at once, because each round costs a whole turn. */
export const review = (work: Case): string[] => [
  ...demandProblems(work),
  ...accused(work.opinion).flatMap((it) => accusationProblems(it, work)),
  ...work.opinion.cautions.flatMap((it) => cautionProblems(it, work)),
  ...looseFailures(work),
  ...droppedFailures(work),
  ...unstableProblems(work),
  ...lossProblems(work),
  ...verdictProblems(work),
  ...reproductionDoubts(work),
]
