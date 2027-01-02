/**
 * Confronts the opinion with what really ran. The investigator concludes, and the record decides. It
 * asks for the proof of what is accused and of what sustains the verdict, and for a reason only when
 * something is gone or a failure left. What merely changed is shown to the investigator by the test.
 */
import { isDeepStrictEqual } from 'node:util'

import type { Ran } from './bench.js'
import { type Difference, isClosed, isOpened, withoutIds } from './compare.js'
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
  /** Failures that change from one run to the next, with what the repetition says of their origin. */
  unsteady?: Map<Check, Origin>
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
/** No, zero and empty are what a test gets from an action that does not exist. */
const isEmpty = ({ got }: Check) =>
  !got || (typeof got === 'object' && Object.keys(got).length === 0)
/** Whether the test went through something that did not exist in the previous version. */
const meetsNew = (result: TestResult, { after }: Check) =>
  result.after.checks.some((check) => fixed(result, check) && isAbsent(twin(result, check)!)) ||
  result.differences.some((it) => isOpened(it) && Number(it.step) <= after)

/** The action or the screen that a check was looking at. */
const lookedAt = (ran: Ran | undefined, { after }: Check) =>
  ran?.steps.findLast(({ n, kind }) => n <= after && kind !== 'valor')
const wasRefused = (ran: Ran | undefined, check: Check) =>
  (lookedAt(ran, check)?.status ?? 0) >= 400

/** Whether the previous version may have failed only because what is tested did not exist there. */
function neverThere(result: TestResult, old: Check, now: Check) {
  const same = isDeepStrictEqual(old.got, now.got)
  if (isAbsent(old)) return !same || meetsNew(result, now)
  // The same wrong value is the same defect. An empty one tells less, so the action decides.
  if (same && !isEmpty(old)) return false
  return wasRefused(result.before, old) && !wasRefused(result.after, now)
}

function checkOrigin(result: TestResult, now: Check): Origin {
  const repeated = result.unsteady?.get(now)
  if (repeated) return repeated
  const old = twin(result, now)
  if (!old) return 'indeterminada'
  if (old.passed) return 'entrega'
  if (neverThere(result, old, now)) return 'indeterminada'
  return isDeepStrictEqual(old.got, now.got) ? 'antes' : 'mudou'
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

/** Everything that proves it also ran and passed in the previous version. */
export function alreadyWorked({ proofs }: Demand, results: Results) {
  const old = proofs.flatMap((proof) =>
    matched(proof, results).map((check) => twin(results.get(proof.test)!, check)),
  )
  return old.length > 0 && old.every((check) => check?.passed)
}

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
export function unfit(
  { test, check }: Proof,
  { results, opinion }: { results: Results; opinion: Pick<Opinion, 'discarded'> },
) {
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
    return [
      'Falta "pedido": uma linha para cada coisa que o chamado pede ou que a entrega promete, com as provas',
    ]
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

/** Whether something is gone in the step that one key names. */
export const hasLoss = (key: string, results: Results) => {
  const [id = '', step] = key.split('#')
  return !!results.get(id)?.differences.some((it) => it.step === step && it.lost.length)
}

/** What left, without the place in the answer, so that one reason serves every screen that shows it. */
export function lossKind({ label, lost }: Pick<Difference, 'label' | 'lost'>) {
  // Two actions that are refused now are two losses, even with the same message.
  if (isClosed({ lost })) return `${withoutIds(label)} ${lost.join()}`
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

/**
 * What an accusation that is not older than the delivery already tells: the loss in the answer that
 * its failed check was looking at, and the same one in the rest of that test. Any other loss is still
 * asked for. In this test, or where the same thing is gone, it may be an effect of the defect.
 */
function toldLosses({ opinion, results }: Case) {
  const shown = accused(opinion)
    .filter((it) => originOf(it, results) !== 'antes')
    .flatMap((it) => failedIn(it, results))
  const told = shown.flatMap(({ result, check }) => {
    const step = String(lookedAt(result.after, check)?.n)
    const seen = result.differences.filter((it) => it.step === step && it.lost.length)
    return seen.map((it) => ({ id: result.id, kind: lossKind(it) }))
  })
  const tests = new Set(shown.map(({ result }) => result.id))
  return {
    shows: (id: string, kind: string) => told.some((it) => it.id === id && it.kind === kind),
    mayCause: (id: string, kind: string) => tests.has(id) || told.some((it) => it.kind === kind),
  }
}

/** `a#3,5 b#2`, in the same way that the opinion may name many steps. */
function keysText(keys: readonly (readonly [string, string])[]) {
  const byTest = Map.groupBy(keys, ([id]) => id)
  return [...byTest].map(([id, all]) => `${id}#${all.map(([, step]) => step).join(',')}`).join(' ')
}

/** The same loss in one or more steps, with every place where it appears. */
interface Loss {
  keys: [string, string][]
  labels: Map<string, string>
  text: string
  /** Where the first one is, and where else the same thing is gone. */
  first: ReadonlySet<string>
  others: Set<string>
}
const clipped = (text: string) => (text.length > 600 ? `${text.slice(0, 600)}…` : text)

function lossText({ keys, labels, others, text }: Loss) {
  const also = others.size ? ` (também em ${[...others].slice(0, 8).join(', ')})` : ''
  return `  "${keysText(keys)}" ${[...labels.values()].join(', ')}: ${clipped(text)}${also}`
}

/** The fields of one loss, without the position in a list. */
const pathsOf = (lost: readonly string[]) =>
  new Set(
    lost
      .map((line) => /^\S*/.exec(line)?.[0].replaceAll(/\[\d+\]/g, '[]') ?? '')
      .filter((path) => /[.\w]$/.test(path)),
  )

/** One more step with a loss that may be known. */
function addLoss(found: Map<string, Loss>, id: string, { step, label, lost }: Difference) {
  const kind = lossKind({ label, lost })
  const paths = pathsOf(lost)
  const same: Loss = found.get(kind) ?? {
    keys: [],
    labels: new Map(),
    text: lost.join('; '),
    first: paths,
    others: new Set(),
  }
  same.keys.push([id, step])
  const action = withoutIds(label)
  if (!same.labels.has(action)) same.labels.set(action, label)
  for (const path of paths) if (!same.first.has(path)) same.others.add(path)
  found.set(kind, same)
}

/** As many lines as fit in one answer. The others are asked for after these. */
function lossList(losses: readonly Loss[]) {
  let room = 10_000
  const shown = losses.map(lossText).filter((line) => (room -= line.length) >= 0)
  const more = losses.length - shown.length
  return shown.join('\n') + (more ? `\n  e mais ${more}, que aparecem depois destas` : '')
}

/** Something that the previous version had and this one does not have. Equal losses are one line. */
function lossProblems(work: Case) {
  const { results, opinion } = work
  const told = toldLosses(work)
  const found = new Map<string, Loss>()
  for (const { id, differences } of results.values()) {
    if (opinion.discarded[id]) continue
    for (const difference of differences.filter(({ lost }) => lost.length)) {
      const why = opinion.explanations[`${id}#${difference.step}`]
      const kind = lossKind(difference)
      const answered = why && (!isBlamed(why) || told.mayCause(id, kind))
      if (!answered && !told.shows(id, kind)) addLoss(found, id, difference)
    }
  }
  if (!found.size) return []
  return [
    `A versão anterior tinha isto e a entregue não tem. Se quem usa perdeu algo que funcionava, é defeito novo, mesmo que um caso parecido já falhasse: acuse com a prova desse teste e com o valor que mudou. Se o pedido ou uma regra manda, diga qual em "explicacoes", com a chave entre aspas. Se é efeito de um defeito que você já acusou, diga "defeito: " e qual:\n${lossList([...found.values()])}`,
  ]
}

/**
 * A step that the investigator calls a defect needs a defect in the opinion. With one, the sentence
 * goes to the report. What is gone is asked for by its own loss.
 */
function unclaimedDefects({ opinion, results }: Case) {
  if (accused(opinion).length) return []
  const open = Object.entries(opinion.explanations)
    .filter(([key, why]) => key.includes('#') && isBlamed(why) && !hasLoss(key, results))
    .filter(([key]) => !opinion.discarded[key.split('#')[0]!])
    .map(([key]) => key)
  if (!open.length) return []
  return [
    `"${open.join(' ')}" está explicado como defeito, e o parecer não acusa nenhum. Acuse o defeito com a prova e com o valor que mudou. Se não é defeito, explique sem começar por "defeito"`,
  ]
}

/** The key of the reason for something asked that left the opinion. */
export const leftRequest = 'saiu do pedido'
/** What an earlier opinion read as asked and the last one does not ask any more. */
export function withdrawnProblems(earlier: Iterable<string>, { demands, explanations }: Opinion) {
  const now = new Set(demands.map(({ text }) => text))
  const gone = [...earlier].filter((text) => !now.has(text)).map((text) => `"${text}"`)
  if (!gone.length || explanations[leftRequest]) return []
  return [
    `Um parecer anterior seu exigia ${gone.join(', ')}, e este não exige mais. Ponha de volta com a prova, ou diga o que saiu e por quê em "explicacoes", na chave "${leftRequest}"`,
  ]
}

/** The key of the reason for a suspicion that left the opinion without any test. */
export const leftSuspicion = 'saiu das suspeitas'
/** What the last opinion suspected. A suspicion also leaves when it becomes an accusation. */
export interface Suspected {
  titles: readonly string[]
  accused: number
}
/** What this opinion suspects now, to compare with the next one. */
export const suspectedIn = (opinion: Opinion): Suspected => ({
  titles: opinion.suspicions.map(({ title }) => title),
  accused: opinion.defects.length + opinion.cautions.length,
})
/** A suspicion that leaves without any new test was not disproved. It was only erased. */
export function withdrawnSuspicions(earlier: Suspected, opinion: Opinion) {
  const now = suspectedIn(opinion)
  const gone = earlier.titles.filter((title) => !now.titles.includes(title))
  const added = now.titles.length - (earlier.titles.length - gone.length)
  const solved = added + Math.max(0, now.accused - earlier.accused)
  if (gone.length <= solved || opinion.explanations[leftSuspicion]) return []
  return [
    `Saiu do parecer sem nenhum teste novo: ${gone.map((title) => `"${title}"`).join(', ')}. Teste, ponha de volta com o motivo em "impediu", ou diga em "explicacoes", na chave "${leftSuspicion}", qual suspeita saiu e o que mostra que não é problema`,
  ]
}

const failuresOf = ({ proofs }: Demand, results: Results) =>
  proofs.flatMap((proof) => matched(proof, results)).filter(({ passed }) => !passed)
/**
 * This part of the request was not delivered: nothing of it works, or what already failed still fails
 * and the delivery fixed nothing there. What a test only prepares also passes, and proves no change.
 */
function isUnmet({ proofs }: Demand, results: Results) {
  const looks = proofs.flatMap((proof) =>
    matched(proof, results).map((check) => ({ result: results.get(proof.test)!, check })),
  )
  const failing = looks.filter(({ check }) => !check.passed)
  const still = failing.some(({ result, check }) => twin(result, check)?.passed === false)
  const changed = looks.some(({ result, check }) => fixed(result, check))
  return failing.length > 0 && (failing.length === looks.length || (still && !changed))
}

/** A delivery is approved only with every demand proved by this investigation. */
const approvalProblems = ({ results, opinion: { demands, defects } }: Case) => {
  const light = defects.filter(({ serious }) => !serious).flatMap((it) => failedIn(it, results))
  const small = new Set(light.map(({ check }) => check))
  const isSmall = (demand: Demand) =>
    !isUnmet(demand, results) && failuresOf(demand, results).every((it) => small.has(it))
  return demands.flatMap((demand) => {
    const found = situationOf(demand, results)
    const situation = found === 'falhou' && isSmall(demand) ? 'provado' : found
    const own = demand.proofs.some(({ test }) => !results.get(test)?.saved)
    if (situation === 'provado' && own) return []
    if (situation === 'provado')
      return [`"${demand.text}" só tem prova de teste guardado. Prove também com um teste seu`]
    return [
      `Aprovar exige "${demand.text}" provado, e ele está como ${situation}. Se só parte do teste prova isso, cite "teste: verificação"`,
    ]
  })
}

/** What the evidence supports, when it is not what the opinion says. */
function verdictProblems(work: Case) {
  const { kind, verdict } = work.opinion
  if (judges(kind))
    return verdict === 'responder'
      ? ['Em chamado, o veredito é aprovar, reprovar ou inconclusivo']
      : deliveryProblems(work)
  if (verdict === 'inconclusivo') return []
  return verdict === 'responder'
    ? idleProblems(work)
    : ['Procura e pergunta não têm entrega para aprovar ou reprovar: o veredito é responder']
}

/** An answer needs a test of this investigation that checked something. */
function idleProblems({ results, opinion: { discarded } }: Case) {
  const tested = [...results.values()].some(
    ({ id, after, saved }) => !saved && !discarded[id] && !after.error && after.checks.length,
  )
  return tested
    ? []
    : ['Nenhum teste seu verificou nada com `ver`, então o veredito é inconclusivo']
}

/** An old failure inside what proves the request usually is another part of the same test. */
const narrower = ' Se só parte do teste prova o pedido, cite "teste: verificação" em "pedido"'

/**
 * A delivery is refused by something asked that it does not do and by a serious new defect. A small
 * one, new or in a corner of the request, goes with the approval, and the report tells it to the
 * person who decides.
 */
function deliveryProblems(work: Case) {
  const { results, opinion } = work
  const { verdict, defects, demands } = opinion
  const unmet = new Set(
    demands.filter((it) => isUnmet(it, results)).flatMap((it) => failuresOf(it, results)),
  )
  const origins = defects.map((it) => ({
    title: it.title,
    asked: isAsked(it, work),
    origin: originOf(it, results),
    serious: it.serious || failedIn(it, results).some(({ check }) => unmet.has(check)),
  }))
  const heavy = origins.filter(({ serious }) => serious)
  const sure = heavy.find(({ asked, origin }) => asked || origin === 'entrega')
  const unknown = heavy.find(({ origin }) => origin === 'indeterminada')
  // What was wrong and is wrong in another way may have become worse, and only then it rejects.
  const changed = heavy.some(({ origin }) => origin === 'mudou')
  if (verdict !== 'reprovar' && sure)
    return [
      `"${sure.title}" tem prova de algo grave e novo ou do próprio pedido, então o veredito é reprovar. Se as provas misturam uma causa antiga com uma nova, separe em dois defeitos.${sure.origin === 'antes' ? narrower : ''}`,
    ]
  const doubtful = unknown || changed || origins.some(({ asked }) => asked)
  if (verdict === 'reprovar' && !sure && !doubtful)
    return [
      'Nenhum defeito grave e novo nem pedido não atendido está provado, então reprovar não se sustenta. Defeito antigo que o pedido não cita não reprova, e com um defeito novo leve a entrega é aprovada com ressalva',
    ]
  if (verdict !== 'aprovar') return []
  if (unknown)
    return [
      `"${unknown.title}" não tem com o que comparar na anterior, porque o que o teste usa pode nem existir lá. Aprovar não se sustenta. Se o defeito é antigo, mostre em um teste que só use o que já existia`,
    ]
  return [...idleProblems(work), ...approvalProblems(work)]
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

/** A suspicion without the reason for having no proof is a test that is missing. */
function openSuspicions({ opinion: { suspicions } }: Case) {
  const open = suspicions.filter(({ blocked }) => !blocked).map(({ title }) => `"${title}"`)
  if (!open.length) return []
  return [
    `Falta testar o que você suspeita: ${open.join(', ')}. Tente também outro caminho, como os mesmos pedidos no servidor no lugar da tela. Se o teste provar, é defeito. Se desmentir, tire do parecer. Só fica como suspeita a que não dá para provar aqui, com o motivo em "impediu": o que falta para testar, é só estranho e nenhuma regra diz o certo, ou é de fora do pedido`,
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
  ...unclaimedDefects(work),
  ...openSuspicions(work),
  ...verdictProblems(work),
  ...reproductionDoubts(work),
]
