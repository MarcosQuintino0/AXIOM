/* What changed between a failure and its retest, only when both ran the same test. */
import type { Outcome } from '../../missions/model.js'
import { protect } from '../protect.js'
import {
  additionalFailures,
  confirmed,
  type GatheredCase,
  type Material,
  materialOf,
  openReviews,
  sameTest,
} from './material.js'
import type { DeliveryDesk, RetestComparison } from './model.js'

type Compared = RetestComparison['cases'][number]

interface Pair {
  origin: Material
  retest: Material
  /** Problem of the origin. Empty when it can be trusted. */
  problem: string
}

const words: Readonly<Record<Outcome, string>> = {
  passed: 'Passou',
  failed: 'Falhou',
  unknown: 'Sem conclusão',
}
const listed = new Intl.ListFormat('pt-BR')

/** What a retest depends on. It is read again each time, because it may change later. */
export interface Origin {
  /** Absent when the investigation that found the failure is gone. */
  material: Material | undefined
  /** Why nothing may be concluded from it. Empty when it still proves what it proved. */
  problem: string
}

/** The origin of a retest. An investigation has none and stands alone. */
export function originOf(desk: DeliveryDesk, { attempt }: Material): Origin | undefined {
  if (attempt.kind !== 'retest') return undefined
  const material = materialOf(desk, attempt.origin)
  if (!material)
    return { material, problem: 'Não encontrei a investigação original deste reteste.' }
  const altered = material.cases.filter((item) => item.tampered).map(({ view }) => view.spec.id)
  const problem =
    altered.length > 0
      ? `A evidência de ${listed.format(altered)} na investigação original, na versão ${material.attempt.version}, foi alterada depois do registro ou está incompleta.`
      : ''
  return { material, problem }
}

/** A planned case keeps its ID. The cases of the reviewer are matched by what they test. */
const counterpart = (before: GatheredCase, retest: Material) =>
  retest.cases.find((item) =>
    before.extra ? sameTest(before, item) : item.view.spec.id === before.view.spec.id,
  )

/** Why two executions of a case may not be compared. Empty when they may. */
function difference(
  before: GatheredCase,
  after: GatheredCase | undefined,
  retest: Material,
): string {
  if (before.tampered || after?.tampered)
    return 'A evidência de um dos lados foi alterada ou está incompleta.'
  if (!after) return 'Este caso não foi repetido do mesmo jeito no reteste.'
  if (!sameTest(before, after)) return 'A regra, os passos ou as conferências mudaram.'
  if (before.status === 'unknown' || after.status === 'unknown')
    return 'Um dos lados terminou sem conclusão.'
  const once = before.status === 'failed' && after.status === 'passed' && !after.extra
  if (once && !confirmed(retest, after)) return 'Passou uma única vez no reteste.'
  return ''
}

function verdictOf(before: Outcome, after: Outcome): Compared['verdict'] {
  if (before === 'failed') return after === 'failed' ? 'still-failing' : 'fixed'
  return after === 'failed' ? 'regressed' : 'kept'
}

const reasons: Readonly<Record<Exclude<Compared['verdict'], 'not-comparable'>, string>> = {
  fixed: 'Mesmo teste, com dados novos: antes falhou e agora passou.',
  'still-failing': 'Mesmo teste, com dados novos: a falha continua.',
  regressed: 'Mesmo teste, com dados novos: antes passou e agora falhou.',
  kept: 'Mesmo teste, com dados novos: passou nas duas versões.',
}

const lost =
  'A investigação original tem evidência alterada ou incompleta, então nada se compara com ela.'

/** The proof to open: the same test in the retest, or the original one. An equal ID is not enough. */
function proofOf(
  before: GatheredCase,
  after: GatheredCase | undefined,
  { origin, retest }: Pair,
): Compared['proof'] {
  const [item, { attempt }] = after && sameTest(before, after) ? [after, retest] : [before, origin]
  return { attempt: attempt.id, caseId: item.view.spec.id, version: attempt.version }
}

function compareCase(before: GatheredCase, pair: Pair): Compared {
  const { retest, problem } = pair
  const after = counterpart(before, retest)
  const found = difference(before, after, retest) || (problem && lost)
  const status = after?.status ?? 'unknown'
  const verdict = found ? 'not-comparable' : verdictOf(before.status, status)
  return {
    caseId: before.view.spec.id,
    title: protect(before.view.spec.title),
    before: words[before.status],
    after: after ? words[status] : 'Não executado',
    verdict,
    reason: verdict === 'not-comparable' ? found : reasons[verdict],
    proof: proofOf(before, after, pair),
  }
}

/** `named` is the ID of each case in the origin, told apart from the same ID in the retest. */
function summarize(
  failed: (Compared & { named: string })[],
  versions: string,
  added: string[],
): string {
  const ids = (verdict: Compared['verdict']) =>
    listed.format(failed.filter((item) => item.verdict === verdict).map((item) => item.named))
  const [still, fixed, open] = [ids('still-failing'), ids('fixed'), ids('not-comparable')]
  const parts = [
    still && `A falha continua: ${still}.`,
    fixed && `Falhou antes e agora passou, com o mesmo teste e dados novos: ${fixed}.`,
    open && `Falhou antes e não pôde ser comparado: ${open}. O reteste não prova essa correção.`,
    added.length > 0 &&
      `Achado adicional: ${listed.format(added)}. Não trate o chamado como corrigido sem analisar esse achado.`,
  ]
  return [`Da versão ${versions}.`, ...parts.filter(Boolean)].join(' ')
}

/** Tell the cases of the reviewer that prove nothing, so that nobody reads them as a finding. */
export function openReviewText(material: Material): string {
  const ids = openReviews(material)
  if (ids.length === 0) return ''
  const [who, verb] =
    ids.length === 1 ? ['caso do revisor, ficou', 'conta'] : ['casos do revisor, ficaram', 'contam']
  return ` ${listed.format(ids)}, ${who} sem conclusão e não ${verb} como falha nem como aprovação.`
}

/** Compare a retest that ended with the investigation that found the failure. */
export function comparisonOf(desk: DeliveryDesk, id: string): RetestComparison | undefined {
  const retest = materialOf(desk, id)
  if (retest?.attempt.kind !== 'retest' || retest.attempt.status !== 'ended') return undefined
  const { material: origin, problem = '' } = originOf(desk, retest) ?? {}
  if (!origin) return undefined
  const pair = { origin, retest, problem }
  const found = new Set(additionalFailures(origin, undefined))
  const failedBefore = ({ status, extra, view }: GatheredCase) =>
    status === 'failed' && (!extra || found.has(view.spec.id))
  const { version: from } = origin.attempt
  const { version: to } = retest.attempt
  const failed = origin.cases.filter(failedBefore).map((item) => ({
    ...compareCase(item, pair),
    named: item.view.spec.id + (item.extra ? ` da versão ${from}` : ''),
  }))
  // A case that lost its evidence is always listed, because nobody knows whether it had failed.
  const isOther = (item: GatheredCase) =>
    item.tampered || (!item.extra && item.status !== 'failed' && counterpart(item, retest))
  const others = origin.cases.filter(isOther).map((item) => compareCase(item, pair))
  const summary = problem
    ? `Sem conclusão: ${problem} Este reteste não prova nenhuma correção.`
    : summarize(failed, `${from} para ${to}`, additionalFailures(retest, origin)) +
      openReviewText(retest)
  return {
    origin: origin.attempt.id,
    retest: id,
    from,
    to,
    comparable:
      problem === '' &&
      from !== to &&
      failed.length > 0 &&
      failed.every((item) => item.verdict !== 'not-comparable'),
    summary,
    cases: [...failed.map(({ named: _named, ...item }) => item), ...others],
  }
}
