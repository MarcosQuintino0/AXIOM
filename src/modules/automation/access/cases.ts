import { digest } from '../../../core/shared/hash.js'
import type {
  AccessCase,
  AccessConflict,
  AccessDecision,
  AccessOperation,
  AccessProfile,
  CaseStatus,
  Combination,
  DecisionValue,
  ExpectedObservation,
} from './model.js'

interface Verdict {
  decision?: DecisionValue
  status: CaseStatus
  expected?: ExpectedObservation
  questions: string[]
}

function unknown(decision: DecisionValue, question: string): Verdict {
  return { decision, status: 'unknown', questions: [question] }
}

function judgeOne(entry: AccessDecision): Verdict {
  const { decision, expected } = entry
  if (decision === 'undecided') return unknown(decision, 'Quem decide se o acesso é permitido?')
  if (entry.approval.status === 'pending')
    return unknown(decision, 'Quem aprova a decisão da regra ' + entry.rule + '?')
  if (!expected) return unknown(decision, 'Qual resultado observável foi aprovado para este caso?')
  if (expected.status === undefined) {
    const question = 'Qual código de resposta foi aprovado para este caso?'
    return { ...unknown(decision, question), expected }
  }
  return { decision, status: 'planned', expected, questions: [] }
}

function judge(matches: readonly AccessDecision[]): Verdict {
  const [first, second] = matches
  if (!first) {
    return {
      status: 'missing',
      questions: ['Qual é a decisão aprovada para esta combinação?'],
    }
  }
  if (second) return unknown('undecided', 'Qual das decisões em conflito vale?')
  return judgeOne(first)
}

/** Report repeated decisions for one combination, separating identical from contradictory. */
export function repeatedDecisions(
  id: string,
  matches: readonly AccessDecision[],
): AccessConflict[] {
  if (matches.length < 2) return []
  const distinct = new Set(matches.map((item) => JSON.stringify(item))).size
  const code = distinct === 1 ? 'duplicate' : 'contradiction'
  const message =
    code === 'duplicate'
      ? 'A mesma decisão foi escrita mais de uma vez.'
      : 'Há decisões diferentes para a mesma combinação.'
  return [{ code, id, message }]
}

function sessionProofs(point: Combination, decision: DecisionValue) {
  if (point.session === 'expired' || point.session === 'not-yet-valid') return ['controlled-clock']
  if (point.session !== 'logged-out' && point.session !== 'revoked') return []
  return [
    'session-worked-before-end',
    ...(decision === 'deny' ? ['session-refused-after-end'] : []),
  ]
}

function effectProofs(effect: AccessOperation['effect'], decision: DecisionValue) {
  if (decision === 'allow') return effect === 'write' ? ['readback'] : []
  if (decision !== 'deny') return []
  const state = effect === 'write' ? ['before', 'after', 'same-entity', 'independent-read'] : []
  return [...state, 'no-protected-content']
}

function cookieProof(operation: AccessOperation, point: Combination, decision?: DecisionValue) {
  if (decision !== 'allow' || point.session !== 'valid') return undefined
  return operation.cookieAttributes?.attributes
}

function caseQuestions(point: Combination, verdict: Verdict) {
  const timed = point.session === 'expired' || point.session === 'not-yet-valid'
  if (!timed) return verdict.questions
  return [
    ...verdict.questions,
    'Que relógio controlado ou massa preparada produz esta sessão sem esperar o tempo?',
  ]
}

export interface CaseSource {
  operation: AccessOperation
  profile: AccessProfile
  matches: readonly AccessDecision[]
}

function definitionOf(point: Combination, source: CaseSource) {
  const decisions = source.matches.map((item) => JSON.stringify(item)).sort()
  const { endpoint, effect, credentials, csrf, cookieAttributes } = source.operation
  const operation = { endpoint, effect, credentials, csrf, cookieAttributes }
  return digest(JSON.stringify([point.id, operation, source.profile, decisions]))
}

/** Turn one applicable combination and its decisions into a planned, missing or unknown case. */
export function buildCase(point: Combination, source: CaseSource): AccessCase {
  const verdict = judge(source.matches)
  const { operation } = source
  const { decision, status, expected } = verdict
  const cookie = cookieProof(operation, point, decision)
  const proofs = decision
    ? [...effectProofs(operation.effect, decision), ...sessionProofs(point, decision)]
    : []
  return {
    ...point,
    definition: definitionOf(point, source),
    ...(operation.endpoint && { endpoint: operation.endpoint }),
    ...(decision && { decision }),
    status,
    ...(expected && { expected }),
    requiresProof: cookie ? [...proofs, 'cookie-attributes'] : proofs,
    ...(cookie && { cookieAttributes: cookie }),
    questions: caseQuestions(point, verdict),
  }
}
