/** Confronts the opinion with what really ran. The investigator concludes, and the record decides. */
import { isDeepStrictEqual } from 'node:util'

import type { Ran } from './bench.js'
import type { Change } from './changes.js'
import type { Difference } from './compare.js'
import type { Check } from './kit.js'
import {
  type Accusation,
  type Answer,
  isDemand,
  judges,
  type Opinion,
  type Plan,
  type PlanItem,
  type Proof,
} from './plan.js'

export interface TestResult {
  id: string
  title: string
  /** Undefined when there is no previous version to compare. */
  before: Ran | undefined
  after: Ran
  differences: Difference[]
}
export type Results = ReadonlyMap<string, TestResult>
/** Born in this delivery, older than it, or without a previous version to tell. */
export type Origin = 'entrega' | 'antes' | 'mudou' | 'indeterminada'
export type Situation = 'provado' | 'falhou' | 'nao-testado' | 'nao-se-aplica' | 'sem-resposta'

export interface Case {
  plan: Plan | undefined
  results: Results
  opinion: Opinion
  changes: readonly Change[]
  /** Checks that already failed in the delivered version, in each earlier run of a test. */
  failed: ReadonlyMap<string, readonly Check[]>
  /** What failed or stopped and then passed with the same file. */
  unstable: ReadonlyMap<string, readonly string[]>
  /** Demands that were in an earlier plan and are not in this one. */
  withdrawn: readonly string[]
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
export function situationOf(answer: Answer | undefined, results: Results): Situation {
  if (!answer) return 'sem-resposta'
  if (answer.skipped) return answer.skipped
  const checks = answer.proofs.flatMap((proof) => matched(proof, results))
  if (!checks.length) return 'sem-resposta'
  return checks.every(({ passed }) => passed) ? 'provado' : 'falhou'
}

function checkOrigin(now: Check, old: Check | undefined): Origin {
  if (!old) return 'indeterminada'
  if (old.passed) return 'entrega'
  if (isDeepStrictEqual(old.got, now.got)) return 'antes'
  // Nothing in the previous version may only mean that the action did not exist there.
  return old.got === null || old.got === undefined ? 'indeterminada' : 'mudou'
}

/**
 * Old means the same wrong result in both versions. Another wrong result only says that it changed.
 * One new failure among the proofs is enough, so that a regression never hides behind an old defect.
 */
export function originOf(accusation: Pick<Accusation, 'proofs'>, results: Results): Origin {
  const found = new Set(
    failedIn(accusation, results).map(({ result, check }) =>
      checkOrigin(check, twin(result, check)),
    ),
  )
  const worst: Origin[] = ['entrega', 'indeterminada', 'mudou', 'antes']
  return worst.find((origin) => found.has(origin)) ?? 'indeterminada'
}

const fixed = (result: TestResult, check: Check) =>
  check.passed && twin(result, check)?.passed === false

/** The problem of the request was shown when a check that failed before passes now. */
export const reproduced = (results: Results) =>
  [...results.values()].some((result) => result.after.checks.some((check) => fixed(result, check)))

const asks = ({ id }: PlanItem) => id.startsWith('E')

/** Whether the defect is a failure of something that the delivery has to meet. */
export function isAsked(
  { proofs }: Pick<Accusation, 'proofs'>,
  { plan, opinion, results }: Pick<Case, 'plan' | 'opinion' | 'results'>,
) {
  const demands = (plan?.items ?? [])
    .filter(({ id }) => isDemand(plan?.kind, id))
    .flatMap(({ id }) => opinion.answers[id]?.proofs ?? [])
  const demanded = new Set(demands.flatMap((proof) => matched(proof, results)))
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

function skippedProblems(id: string, { skipped, note }: Answer) {
  if (!note) return [`${id} está como ${skipped}, sem dizer o motivo em "nota"`]
  if (skipped === 'nao-testado' || /^[RJ]/.test(id)) return []
  return [
    `${id} está no plano, então rode um teste que passe por ali. Se aqui não há como rodar, use nao-testado`,
  ]
}

/** Something that the request demands and that already passed before was not delivered now. */
function alreadyWorked({ proofs, note }: Answer, { results }: Case) {
  const compared = proofs.filter(({ test }) => results.get(test)?.before)
  if (note || !compared.length) return false
  return !compared.some((proof) =>
    matched(proof, results).some((check) => fixed(results.get(proof.test)!, check)),
  )
}

function itemProblems(item: PlanItem, work: Case) {
  const { id, text } = item
  const answer = work.opinion.answers[id]
  if (!answer || (!answer.proofs.length && !answer.skipped))
    return [`Falta responder ${id}: ${text}`]
  if (answer.skipped) return skippedProblems(id, answer)
  const broken = answer.proofs.map((proof) => unfit(proof, work)).filter(Boolean)
  if (broken.length) return broken.map((why) => `${id}: ${why}`)
  const passed = situationOf(answer, work.results) === 'provado'
  const complains = work.plan?.kind !== 'conferencia'
  if (!asks(item) || !complains || !passed || !alreadyWorked(answer, work)) return []
  return [
    `${id}: nenhuma dessas verificações falhou na anterior e passou na entregue. Se isso já funcionava antes, diga em "nota"`,
  ]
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

/** A failure that nobody mentions is either a defect or a wrong test. */
function looseFailures(work: Case) {
  const { results, opinion } = work
  const proofs = [...opinion.defects, ...opinion.cautions].flatMap((it) => it.proofs)
  return [...results.values()].flatMap((result) => {
    const { id, after } = result
    if (opinion.discarded[id]) return []
    if (after.error) return [`${id} parou antes do fim (${after.error.slice(0, 200)}). ${repair}`]
    const own = proofs.filter(({ test }) => test === id)
    if (own.some(({ check }) => !check)) return []
    const open = failures(result).filter(({ name }) => !own.some(({ check }) => check === name))
    if (!open.length) return []
    const names = quoted(open)
    return [
      `Falhou em ${id} na entregue e não está nas provas de nenhum defeito: ${names}. ${repair}`,
    ]
  })
}

/** A failure may leave because the test was wrong, but never in silence. */
const droppedFailures = ({ failed, opinion, results }: Case) =>
  [...failed].flatMap(([id, checks]) => {
    const after = results.get(id)?.after
    const gone = checks.filter(
      ({ name, wanted }) =>
        !named(after, name).some((check) => isDeepStrictEqual(check.wanted, wanted)),
    )
    if (!gone.length || opinion.discarded[id] || opinion.doubts[`sumiu ${id}`]) return []
    const how = after
      ? 'depois saiu do arquivo ou mudou o valor esperado. Diga'
      : 'não rodou de novo depois do último `ambiente`. Rode outra vez ou diga'
    return [
      `Em ${id}, ${quoted(gone)} falhou na entregue e ${how} por quê em "duvidas", na chave "sumiu ${id}"`,
    ]
  })

/** The same file that failed and then passed met something that does not always happen. */
const unstableProblems = ({ unstable, opinion }: Case) =>
  [...unstable].flatMap(([id, events]) => {
    if (opinion.discarded[id] || opinion.doubts[`instavel ${id}`]) return []
    return [
      `Em ${id}, ${events.join(' e ')} na entregue, e o mesmo arquivo também passou. Pode ser um defeito que só aparece às vezes: ache a condição que o causa, ou diga por quê em "duvidas", na chave "instavel ${id}"`,
    ]
  })

/** A demand that left the plan would never be answered. */
function withdrawnProblems({ withdrawn, opinion }: Case) {
  if (!withdrawn.length || opinion.doubts.plano) return []
  const items = withdrawn.map((text) => `"${text}"`).join(', ')
  return [
    `O plano anterior exigia ${items}, e o atual não. Devolva ao plano ou diga por quê em "duvidas", na chave "plano"`,
  ]
}

/** Differences that the opinion does not explain. What is gone comes first. */
function differenceProblems({ results, opinion }: Case) {
  const lines = [...results.values()]
    .filter(({ id }) => !opinion.discarded[id])
    .flatMap(({ id, differences }) =>
      differences.map((difference) => ({ ...difference, key: `${id}#${difference.step}` })),
    )
    .filter(({ key }) => !opinion.differences[key])
    .toSorted((one, two) => Number(two.lost.length > 0) - Number(one.lost.length > 0))
    .map(({ key, label, lost, changed }) => {
      return `  ${key} ${label}: ${lost.length ? `SUMIU ${lost.join('; ')}` : changed.join('; ')}`
    })
  if (!lines.length) return []
  return [
    `Falta explicar em "diferencas" por que cada mudança está certa. Só está certa se o pedido ou uma regra manda. Se quem usa perdeu algo e ninguém pediu, é defeito:\n${lines.join('\n')}`,
  ]
}

/** Whether the investigator says that a difference is the defect itself. */
export const isBlamed = (why = '') =>
  /^defeito\b(?! (?:antigo )?(?:corrigido|resolvido)(?!.*\bparte\b))/i.test(why)

/** What the previous version showed, or what was explained as a defect, in one test. */
function losses(id: string, { results, opinion }: Case) {
  const found = (results.get(id)?.differences ?? []).filter(
    ({ step, lost }) => lost.length || isBlamed(opinion.differences[`${id}#${step}`]),
  )
  return found.flatMap(({ lost, changed }) => (lost.length ? lost : changed))
}

/**
 * An old defect that now also happens where something used to work is a new one there. A check that
 * only says yes or no fails in the same way in both versions, so the record has to tell.
 */
function hiddenWorsening(work: Case) {
  const { opinion, results } = work
  const accused = [...opinion.defects, ...opinion.cautions]
  const old = accused.filter((it) => originOf(it, results) === 'antes')
  const others = accused.filter((it) => !old.includes(it)).flatMap(({ proofs }) => proofs)
  return old.flatMap(({ title, proofs }) =>
    [...new Set(proofs.map(({ test }) => test))].flatMap((id) => {
      const lost = losses(id, work)
      const told = opinion.doubts[`piorou ${id}`] || others.some(({ test }) => test === id)
      if (!lost.length || told) return []
      return [
        `"${title}" está como defeito antigo, mas em ${id} a anterior tinha algo que a entregue não tem: ${lost.slice(0, 2).join('; ')}. Um caso que funcionava e parou é defeito novo, mesmo que um caso parecido já falhasse. Prove com o valor que mudou, e não com sim ou não. Se ninguém perdeu nada, diga por quê em "duvidas", na chave "piorou ${id}"`,
      ]
    }),
  )
}

/** A difference that is the defect itself needs a defect that shows it. */
function unclaimedDefects({ results, opinion }: Case) {
  const accused = [...opinion.defects, ...opinion.cautions]
  const shown = new Set(accused.flatMap(({ proofs }) => proofs.map(({ test }) => test)))
  const open = Object.entries(opinion.differences)
    .filter(([key, why]) => isBlamed(why) && !shown.has(key.split('#')[0]!))
    .map(([key]) => key)
    .filter((key) => results.has(key.split('#')[0]!) && !opinion.discarded[key.split('#')[0]!])
  if (!open.length) return []
  return [
    `${open.join(', ')}: a diferença está explicada como defeito, mas nenhum defeito do parecer tem prova desse teste. Acrescente um defeito, ou uma prova desse teste ao defeito que já existe, com o valor que mudou. Se não é defeito, explique sem começar por "defeito"`,
  ]
}

/** The explanation given to a changed file, by its name or by a folder above it. */
export const explained = (file: string, given: Readonly<Record<string, string>>) =>
  Object.entries(given).find(
    ([key]) =>
      file === key ||
      file.endsWith(`/${key}`) ||
      file.includes(key.endsWith('/') ? key : `${key}/`),
  )?.[1]

/** A change that looks harmless is exactly the one that nobody tests. */
function changeProblems({ changes, opinion, results }: Case) {
  if (opinion.verdict !== 'aprovar' || ![...results.values()].some(({ before }) => before))
    return []
  const open = changes.filter(
    ({ file, test, generated }) => !test && !generated && !explained(file, opinion.changes),
  )
  if (!open.length) return []
  const names = open.map(({ file }) => file).join(', ')
  return [
    `Falta dizer em "mudancas" qual teste passa por cada arquivo que mudou, ou por que nenhum passa: ${names}`,
  ]
}

/** A delivery is approved only with every demand proved. */
function approvalProblems({ plan, results, opinion: { answers } }: Case) {
  return (plan?.items ?? []).filter(asks).flatMap(({ id }) => {
    const situation = situationOf(answers[id], results)
    if (situation === 'provado' || situation === 'sem-resposta') return []
    // Each failure of a check before a release is a defect, and its origin already decides.
    if (situation === 'falhou' && plan?.kind === 'conferencia') return []
    return [
      `Aprovar exige ${id} provado, e ele está como ${situation}. Se só parte do teste prova este item, cite "teste: verificação"`,
    ]
  })
}

/** What the evidence supports, when it is not what the opinion says. */
function verdictProblems(work: Case) {
  const { verdict } = work.opinion
  if (judges(work.plan?.kind))
    return verdict === 'responder'
      ? ['Em chamado e conferência, o veredito é aprovar, reprovar ou inconclusivo']
      : ticketProblems(work)
  if (verdict === 'inconclusivo') return []
  if (verdict !== 'responder')
    return ['Busca e pergunta não têm entrega para aprovar ou reprovar: o veredito é responder']
  const tested = Object.values(work.opinion.answers).some((answer) =>
    ['provado', 'falhou'].includes(situationOf(answer, work.results)),
  )
  return tested ? [] : ['Nenhum item do plano foi testado, então o veredito é inconclusivo']
}

/** A delivery is refused by a new defect or by a demand that it does not meet. */
function ticketProblems(work: Case) {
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
      `"${sure.title}" tem prova de algo novo ou do próprio pedido, então o veredito é reprovar. Se as provas misturam uma causa antiga com uma nova, separe em dois defeitos. Se a falha é antiga e não envolve o que é novo, cite nos itens J só a verificação do que é novo`,
    ]
  if (verdict === 'reprovar' && !sure && !unknown && !changed)
    return [
      'Nenhum defeito novo nem pedido não atendido está provado, então reprovar não se sustenta. Defeito antigo que o pedido não cita não reprova',
    ]
  if (verdict !== 'aprovar') return []
  if (unknown)
    return [
      `"${unknown.title}" não tem com o que comparar na anterior, então não dá para dizer que já existia. Aprovar não se sustenta`,
    ]
  return approvalProblems(work)
}

/** The step before a failed check was refused. The refusal may come from a wrong test. */
function refusedDoubts({ results, opinion }: Case) {
  return opinion.defects.flatMap(({ title, proofs: [{ test, check }] }) => {
    const after = results.get(test)?.after
    const last = named(after, check).find(({ passed }) => !passed)?.after ?? 0
    const step = after?.steps.findLast(({ n, status }) => n <= last && (status ?? 0) >= 400)
    if (!step || opinion.doubts[`recusa ${test}`]) return []
    return [
      `"${title}": antes dessa verificação o passo ${step.n} (${step.label}) foi recusado com ${step.status}. Confira o corpo que você enviou. Se a recusa é mesmo do produto, diga como sabe em "duvidas", na chave "recusa ${test}"`,
    ]
  })
}

function reproductionDoubts({ plan, results, opinion }: Case) {
  const compared = [...results.values()].some(({ before }) => before)
  const settled =
    plan?.kind === 'conferencia' ||
    opinion.verdict !== 'aprovar' ||
    !compared ||
    reproduced(results)
  if (settled || opinion.doubts.reproducao) return []
  return [
    'Nenhuma verificação falhou na anterior e passou na entregue, então você não mostrou o problema do pedido. Reveja a condição e a entrega escolhida. Se o pedido não muda nada que dê para ver, explique em "duvidas", na chave "reproducao"',
  ]
}

/** Everything that the record does not support, at once, because each round costs a whole turn. */
export function review(work: Case): string[] {
  const { plan, opinion } = work
  if (!plan) return ['Entregue o plano antes do parecer.']
  return [
    ...plan.items.flatMap((item) => itemProblems(item, work)),
    ...[...opinion.defects, ...opinion.cautions].flatMap((it) => accusationProblems(it, work)),
    ...opinion.cautions.flatMap((it) => cautionProblems(it, work)),
    ...looseFailures(work),
    ...droppedFailures(work),
    ...unstableProblems(work),
    ...withdrawnProblems(work),
    ...differenceProblems(work),
    ...hiddenWorsening(work),
    ...unclaimedDefects(work),
    ...changeProblems(work),
    ...verdictProblems(work),
    ...refusedDoubts(work),
    ...reproductionDoubts(work),
  ]
}
