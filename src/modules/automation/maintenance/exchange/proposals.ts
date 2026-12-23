import { redact } from '../../../../context/safety.js'
import type { ResolvedCatalogRule } from '../../rules/model.js'
import { assessTrial } from '../efficacy/trials.js'
import { expectationKey } from '../expectation.js'
import type { Requirement, RequirementProof } from '../model.js'
import { assessCurrent } from '../proof.js'
import { compareText } from '../view.js'
import type {
  CriterionState,
  EvidenceReference,
  ExchangeContext,
  Nature,
  Pending,
  PreviousRecord,
  Proposal,
  ProposalKind,
  Tag,
} from './model.js'
import { proposalId, tagOf, tagText } from './tag.js'

const MAX_TEXT = 4000

/** One assessed requirement that supports one proposal. */
interface Candidate {
  requirement: Requirement
  rule: ResolvedCatalogRule
  criterion: CriterionState
  tag: Tag
  reference: EvidenceReference
}

interface Assessment {
  candidates: Candidate[]
  pending: Pending[]
}

const WITHHELD: Partial<Record<CriterionState, string>> = {
  changed: 'criterion-changed',
  unavailable: 'criterion-unavailable',
  conflict: 'criterion-conflict',
}

const PENDING_STEPS = new Map([
  ['criterion-changed', 'Revisar o registro alterado na base e refazer a relação com a regra.'],
  ['criterion-unavailable', 'Restaurar o acesso ao registro relacionado ou revisar a relação.'],
  ['criterion-conflict', 'Resolver o conflito entre os registros da base antes de propor.'],
  ['stale-requirement', 'Atualizar o requisito para a revisão atual da regra.'],
  ['criterion-open-question', 'Responder a pergunta aberta da regra antes de propor.'],
  ['case-outside-rule', 'Ligar o caso à regra no catálogo ou corrigir o requisito.'],
  ['case-not-located', 'Localizar o caso na suíte e confirmar que ele não está ignorado.'],
  ['unsafe-text', 'Remover dados sensíveis dos rótulos exportados e gerar o intercâmbio de novo.'],
  ['text-too-long', 'Encurtar os rótulos exportados do requisito e dos casos.'],
  ['contradictory-evidence', 'Conciliar os requisitos e as execuções que se contradizem.'],
])

const DEFAULT_STEP = 'Conferir o motivo, completar a prova e gerar o intercâmbio de novo.'

function pendingFor(context: ExchangeContext, requirement: Requirement, reason: string): Pending {
  return {
    requirement: requirement.id,
    rule: requirement.rule,
    reason,
    responsible: context.request.responsible,
    nextStep: PENDING_STEPS.get(reason) ?? DEFAULT_STEP,
  }
}

/** Return the first reason that withholds a requirement, or what supports its proposal. */
function screen(context: ExchangeContext, requirement: Requirement) {
  // A rule without a criterion view has no support that could be checked.
  const criterion = context.criteria.get(requirement.rule)?.state ?? 'unavailable'
  const withheld = WITHHELD[criterion]
  if (withheld) return withheld
  const rule = context.maintenance.catalog.rules.find(({ code }) => code === requirement.rule)
  if (rule?.source.revision !== requirement.revision) return 'stale-requirement'
  if (rule.pending) return 'criterion-open-question'
  const found = rule.cases.find(({ id }) => id === requirement.case)
  if (!found) return 'case-outside-rule'
  if (found.state !== 'found') return 'case-not-located'
  const proof = assessCurrent(requirement, context.run)
  if (proof.state !== 'proven' && proof.state !== 'failed') return proof.reason
  return { rule, criterion, proof }
}

interface Supported {
  rule: ResolvedCatalogRule
  criterion: CriterionState
  proof: RequirementProof
}

function candidate(
  context: ExchangeContext,
  { rule, criterion, proof }: Supported,
  [kind, nature]: [ProposalKind, Nature],
): Candidate {
  const { run, view } = context
  const { requirement, attempts } = proof
  const reference = {
    evidence: run.id,
    delivery: run.batch.delivery,
    testRevision: run.batch.scope.testRevision,
    requirement: requirement.id,
    case: requirement.case,
    attempts: attempts.length,
  }
  return { requirement, rule, criterion, tag: tagOf(view, requirement, kind, nature), reference }
}

/** A proof detects the supplied defect only when no trial of it missed or raised a false alarm. */
function detection(context: ExchangeContext, supported: Supported): Assessment {
  const { requirement } = supported.proof
  const trials = context.maintenance.request.trials
    .filter((trial) => trial.requirement === requirement.id)
    .map((trial) => assessTrial(context.maintenance, trial))
  const pending = trials
    .filter(({ state }) => state !== 'demonstrated')
    .map(({ reason }) => pendingFor(context, requirement, 'trial-' + reason))
  const detects =
    trials.some(({ state }) => state === 'demonstrated') &&
    !trials.some(({ state }) => state === 'not-detected' || state === 'false-positive')
  const candidates = detects ? [candidate(context, supported, ['evidence', 'control'])] : []
  return { candidates, pending }
}

function assess(context: ExchangeContext, requirement: Requirement): Assessment {
  const supported = screen(context, requirement)
  if (typeof supported === 'string')
    return { candidates: [], pending: [pendingFor(context, requirement, supported)] }
  if (supported.proof.state === 'failed') {
    const divergence = candidate(context, supported, ['evidence', 'divergence'])
    return { candidates: [divergence], pending: [] }
  }
  const detected = detection(context, supported)
  const control = candidate(context, supported, ['test', 'control'])
  return { candidates: [control, ...detected.candidates], pending: detected.pending }
}

function groupBy(candidates: Candidate[], key: (item: Candidate) => string) {
  const groups = new Map<string, [Candidate, ...Candidate[]]>()
  for (const item of candidates) {
    const group = groups.get(key(item))
    if (group) group.push(item)
    else groups.set(key(item), [item])
  }
  return [...groups.values()]
}

const effectKey = ({ tag }: Candidate) => tag.effect + tag.revision

/** Effects with both outcomes, or with different expectations, under one revision. */
function contradictions(candidates: Candidate[]) {
  const distinct = (group: Candidate[], value: (item: Candidate) => string) =>
    new Set(group.map(value)).size > 1
  return new Set(
    groupBy(candidates, effectKey)
      .filter(
        (group) =>
          distinct(
            group.filter(({ tag }) => isMain(tag)),
            ({ tag }) => tag.nature,
          ) || distinct(group, ({ requirement }) => expectationKey(requirement)),
      )
      .map(([first]) => effectKey(first)),
  )
}

/** The detection record is the only one that does not state the current result of the effect. */
function isMain({ kind, nature }: Tag) {
  return kind !== 'evidence' || nature !== 'control'
}

const unique = (values: string[]) => [...new Set(values)].sort(compareText)

function classification(tag: Tag) {
  if (!isMain(tag)) return 'Detecção demonstrada'
  return tag.nature === 'control' ? 'Teste automatizado' : 'Divergência observada'
}

/**
 * Every label that the line carries. Values of the proof and the free-text rule description, which
 * may state values, are deliberately not among them.
 */
function labels(context: ExchangeContext, group: [Candidate, ...Candidate[]]) {
  const [{ requirement, rule, reference }] = group
  const { operations } = context.maintenance.requirements
  const endpoint = operations.find(({ id }) => id === requirement.operation)?.endpoint
  return {
    code: rule.code,
    revision: requirement.revision,
    operation: requirement.operation,
    endpoint: endpoint ?? '',
    condition: requirement.condition,
    step: requirement.step,
    stage: requirement.subject.stage,
    target: requirement.subject.target,
    field: requirement.subject.field,
    cases: unique(group.map((item) => item.reference.case)).join(', '),
    evidence: reference.evidence,
    delivery: reference.delivery,
    testRevision: reference.testRevision,
  }
}

function sentence(tag: Tag, item: ReturnType<typeof labels>) {
  const endpoint = item.endpoint && ' (' + item.endpoint + ')'
  const line = [
    `${classification(tag)} no critério ${item.code} revisão ${item.revision}.`,
    `Operação ${item.operation}${endpoint}; condição ${item.condition}; etapa ${item.step};`,
    `estágio ${item.stage}; alvo ${item.target}; campo ${item.field}; casos ${item.cases};`,
    `evidência ${item.evidence}, entrega ${item.delivery},`,
    `revisão dos testes ${item.testRevision}.`,
    'Observação da automação, não é regra aprovada.',
  ]
  return line.join(' ').replace(/\s+/gu, ' ')
}

const UUID_OR_HASH =
  /\b(?:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}|[a-f0-9]{40}|[a-f0-9]{64})\b/giu
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/u
const LONG_NUMBER = /(?<![\p{L}\p{N}])\d(?:[ ./-]?\d){10,}(?![\p{L}\p{N}])/u

/** Credentials, e-mail addresses and document, phone or card like numbers. */
function unsafe(value: string) {
  const plain = value.replace(UUID_OR_HASH, ' ')
  return redact(value) !== value || EMAIL.test(plain) || LONG_NUMBER.test(plain)
}

function stateOf(tag: Tag, previous: PreviousRecord[]): Proposal['state'] {
  const id = proposalId(tag)
  if (previous.some((item) => !item.stale && proposalId(item.tag) === id)) return 'known'
  const changed = previous.some(
    ({ tag: other }) =>
      isMain(tag) &&
      isMain(other) &&
      other.effect === tag.effect &&
      other.revision === tag.revision &&
      other.nature !== tag.nature,
  )
  return changed ? 'changed' : 'new'
}

function nextStep({ tag, state, criterion }: Pick<Proposal, 'tag' | 'state' | 'criterion'>) {
  if (state === 'known') return 'Nada a enviar: a base já tem este registro.'
  if (criterion !== 'linked')
    return 'Relacionar o critério a uma regra aprovada antes de usá-lo como expectativa.'
  if (state === 'changed')
    return 'Comparar com o registro anterior, que informa outro resultado, antes de sincronizar.'
  if (tag.nature === 'divergence')
    return 'Encaminhar a divergência para parecer independente, sem alterar a expectativa.'
  return isMain(tag)
    ? 'Conferir a prévia e sincronizar o teste como observação.'
    : 'Conferir a prévia e sincronizar a detecção como evidência da proteção.'
}

function propose(
  context: ExchangeContext,
  group: [Candidate, ...Candidate[]],
  previous: PreviousRecord[],
): Proposal | string {
  const [{ tag, criterion, requirement }] = group
  const item = labels(context, group)
  const body = sentence(tag, item)
  const text = tagText(tag) + body
  if ([...Object.values(item), body].some(unsafe) || redact(text) !== text) return 'unsafe-text'
  if (text.length > MAX_TEXT) return 'text-too-long'
  const state = stateOf(tag, previous)
  return {
    id: proposalId(tag),
    tag,
    state,
    rule: item.code,
    revision: requirement.revision,
    criterion,
    requirements: unique(group.map((entry) => entry.requirement.id)),
    references: group
      .map(({ reference }) => reference)
      .sort((left, right) => compareText(left.requirement, right.requirement)),
    text,
    responsible: context.request.responsible,
    nextStep: nextStep({ tag, state, criterion }),
  }
}

function sortPending(items: Pending[]) {
  const byKey = new Map(
    items.map((item) => [JSON.stringify([item.requirement, item.reason]), item]),
  )
  return [...byKey.values()].sort(
    (left, right) =>
      compareText(left.requirement, right.requirement) || compareText(left.reason, right.reason),
  )
}

/**
 * Turn the proofs of the current run into records for the collection. A requirement without
 * sound support is reported as pending. Texts never carry expected, observed or entity values.
 */
export function buildProposals(
  context: ExchangeContext,
  previous: PreviousRecord[],
): { proposals: Proposal[]; pending: Pending[] } {
  const assessed = context.maintenance.requirements.requirements.map((item) =>
    assess(context, item),
  )
  const candidates = assessed.flatMap((item) => item.candidates)
  const pending = assessed.flatMap((item) => item.pending)
  const conflicting = contradictions(candidates)
  const proposals: Proposal[] = []
  for (const group of groupBy(candidates, ({ tag }) => proposalId(tag))) {
    const [first] = group
    const result = conflicting.has(effectKey(first))
      ? 'contradictory-evidence'
      : propose(context, group, previous)
    if (typeof result !== 'string') proposals.push(result)
    else pending.push(...group.map((item) => pendingFor(context, item.requirement, result)))
  }
  proposals.sort((left, right) => compareText(left.id, right.id))
  return { proposals, pending: sortPending(pending) }
}
