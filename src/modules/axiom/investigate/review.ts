/** Confronts the opinion with what really ran. The investigator concludes, and the record decides. */
import { isDeepStrictEqual } from 'node:util'

import type { Ran } from './bench.js'
import type { Change } from './changes.js'
import type { Difference } from './compare.js'
import type { Check } from './kit.js'
import type { Accusation, Answer, Opinion, Plan, PlanItem, Proof } from './plan.js'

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
  /** Checks that failed in the delivered version and left the file afterwards, by test. */
  dropped: ReadonlyMap<string, ReadonlySet<string>>
  /** Whether a sentence was already written in this file before the delivery. */
  written: (file: string, sentence: string) => boolean
}

/** The last value of each check, because a test may look at the same thing twice. */
const latest = (ran: Ran | undefined) =>
  new Map((ran?.checks ?? []).map((check) => [check.name, check]))
/** Names of the checks that failed in the delivered version. */
export const failures = ({ after }: Pick<TestResult, 'after'>) =>
  [...latest(after).values()].filter(({ passed }) => !passed).map(({ name }) => name)

/** The checks that one proof names. */
function matched({ test, check }: Proof, results: Results): Check[] {
  const all = [...latest(results.get(test)?.after).values()]
  return check ? all.filter(({ name }) => name === check) : all
}

/** AXIOM reads the record. The investigator only says where to look. */
export function situationOf(answer: Answer | undefined, results: Results): Situation {
  if (!answer) return 'sem-resposta'
  if (answer.skipped) return answer.skipped
  const checks = answer.proofs.flatMap((proof) => matched(proof, results))
  if (!checks.length) return 'sem-resposta'
  return checks.every(({ passed }) => passed) ? 'provado' : 'falhou'
}

/** Old means the same wrong result in both versions. Another wrong result only says that it changed. */
export function originOf({ proofs: [{ test, check }] }: Accusation, results: Results): Origin {
  const before = results.get(test)?.before
  const old = latest(before).get(check)
  if (!old) return 'indeterminada'
  if (old.passed) return 'entrega'
  const now = latest(results.get(test)?.after).get(check)
  if (isDeepStrictEqual(old.got, now?.got)) return 'antes'
  // Nothing in the previous version may only mean that the action did not exist there.
  return old.got === null || old.got === undefined ? 'indeterminada' : 'mudou'
}

const fixed = ({ name, passed }: Check, before: Ran | undefined) =>
  passed && latest(before).get(name)?.passed === false
const fixes = ({ before, after }: TestResult) => after.checks.some((check) => fixed(check, before))

/** The problem of the request was shown when a check that failed before passes now. */
export const reproduced = (results: Results) => [...results.values()].some(fixes)

const asks = ({ id }: PlanItem) => id.startsWith('E')

/** Whether the defect is a failure of something that the ticket demands. */
export function isAsked(
  { proofs }: Accusation,
  { plan, opinion, results }: Pick<Case, 'plan' | 'opinion' | 'results'>,
) {
  if (plan?.kind !== 'chamado') return false
  const key = (proof: Proof) =>
    matched(proof, results)
      .filter(({ passed }) => !passed)
      .map(({ name }) => `${proof.test} ${name}`)
  const demanded = new Set(
    plan.items.filter(asks).flatMap(({ id }) => (opinion.answers[id]?.proofs ?? []).flatMap(key)),
  )
  return proofs.flatMap(key).some((it) => demanded.has(it))
}

/** What stops a proof from proving anything. */
function unfit({ test, check }: Proof, { results, opinion }: Case) {
  const found = results.get(test)
  if (!found) return `o teste ${test} não rodou`
  if (opinion.discarded[test]) return `o teste ${test} está em descartados`
  if (found.after.error) return `o teste ${test} parou antes do fim, então não prova nada`
  if (!found.after.checks.length) return `o teste ${test} não tem nenhuma verificação com \`ver\``
  return check && !latest(found.after).has(check)
    ? `não existe a verificação "${check}" em ${test}`
    : ''
}

function skippedProblems(id: string, { skipped, note }: Answer) {
  if (!note) return [`${id} está como ${skipped}, sem dizer o motivo em "nota"`]
  if (skipped === 'nao-testado' || id.startsWith('R')) return []
  return [
    `${id} está no plano, então rode um teste que passe por ali. Se aqui não há como rodar, use nao-testado`,
  ]
}

/** Something that the request demands and that already passed before was not delivered now. */
function alreadyWorked({ proofs, note }: Answer, { results }: Case) {
  const ranBefore = (test: string) => results.get(test)?.before
  if (note || !proofs.some(({ test }) => ranBefore(test))) return false
  return !proofs.some((proof) =>
    matched(proof, results).some((check) => fixed(check, ranBefore(proof.test))),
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
  if (!asks(item) || !passed || !alreadyWorked(answer, work)) return []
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
    const open = failures(result).filter((name) => !own.some(({ check }) => check === name))
    if (!open.length) return []
    const names = open.map((name) => `"${name}"`).join(', ')
    return [
      `Falhou em ${id} na entregue e não está nas provas de nenhum defeito: ${names}. ${repair}`,
    ]
  })
}

/** A failure may leave the file because the test was wrong, but never in silence. */
const droppedFailures = ({ dropped, opinion, results }: Case) =>
  [...dropped].flatMap(([id, names]) => {
    const now = latest(results.get(id)?.after)
    const gone = [...names].filter((name) => !now.has(name))
    if (!gone.length || opinion.discarded[id] || opinion.doubts[`sumiu ${id}`]) return []
    return [
      `Em ${id}, ${gone.map((name) => `"${name}"`).join(', ')} falhou na entregue e depois saiu do arquivo. Diga por quê em "duvidas", na chave "sumiu ${id}"`,
    ]
  })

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
    return [
      `Aprovar exige ${id} provado, e ele está como ${situation}. Se só parte do teste prova este item, cite "teste: verificação"`,
    ]
  })
}

/** What the evidence supports, when it is not what the opinion says. */
function verdictProblems(work: Case) {
  const { verdict } = work.opinion
  if (work.plan?.kind === 'chamado')
    return verdict === 'responder'
      ? ['Em chamado, o veredito é aprovar, reprovar ou inconclusivo']
      : ticketProblems(work)
  return verdict === 'responder' || verdict === 'inconclusivo'
    ? []
    : ['Busca e pergunta não têm entrega para aprovar ou reprovar: o veredito é responder']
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
  const unsure = origins.find(({ origin }) => origin === 'indeterminada' || origin === 'mudou')
  if (verdict !== 'reprovar' && sure)
    return [`"${sure.title}" é novo ou é o próprio pedido, então o veredito é reprovar`]
  if (verdict === 'reprovar' && !sure && !unsure)
    return [
      'Nenhum defeito novo nem pedido não atendido está provado, então reprovar não se sustenta. Defeito antigo que o pedido não cita não reprova',
    ]
  if (verdict !== 'aprovar') return []
  if (unsure)
    return [
      `"${unsure.title}" não deu o mesmo resultado na anterior, então não dá para dizer que já existia. Aprovar não se sustenta`,
    ]
  return approvalProblems(work)
}

/** The step before a failed check was refused. The refusal may come from a wrong test. */
function refusedDoubts({ results, opinion }: Case) {
  return opinion.defects.flatMap(({ title, proofs: [{ test, check }] }) => {
    const after = results.get(test)?.after
    const last = latest(after).get(check)?.after ?? 0
    const step = after?.steps.findLast(({ n, status }) => n <= last && (status ?? 0) >= 400)
    if (!step || opinion.doubts[`recusa ${test}`]) return []
    return [
      `"${title}": antes dessa verificação o passo ${step.n} (${step.label}) foi recusado com ${step.status}. Confira o corpo que você enviou. Se a recusa é mesmo do produto, diga como sabe em "duvidas", na chave "recusa ${test}"`,
    ]
  })
}

function reproductionDoubts({ results, opinion }: Case) {
  const compared = [...results.values()].some(({ before }) => before)
  const settled = opinion.verdict !== 'aprovar' || !compared || reproduced(results)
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
    ...differenceProblems(work),
    ...changeProblems(work),
    ...verdictProblems(work),
    ...refusedDoubts(work),
    ...reproductionDoubts(work),
  ]
}
