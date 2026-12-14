import type { Relevance } from './evidence-types.js'
import type {
  EvidenceKey,
  ImpactChangeWithCoverage,
  ImpactEvidence,
  ImpactNetwork,
  ImpactPath,
  SignalsByFile,
  Snapshot,
} from './impact.js'
import { safeLabel } from './safety.js'

export interface ImpactRisk {
  id: string
  title: string
  reason: string
  priority: keyof typeof priorityRank
  confidence: 'inferred'
  changes: [string]
  affected: string[]
  edges: string[]
  evidence: ImpactEvidence[]
  coverage: ImpactChangeWithCoverage['coverage']
}

const authorization =
  /(?:^|[^a-z])(?:auth(?:entication|orization)?|authorize|permission|access[ _-]?control|acl|rbac|roles?|polic(?:y|ies)|session|middleware|guards?)(?=$|[^a-z])/i
const dataContract =
  /(?:^|[^a-z])(?:migrations?|schema|validat(?:e|ion|or)|serializ(?:e|er|ation)|contracts?|openapi|transaction)(?=$|[^a-z])/i
const errorHandling =
  /(?:^|[^a-z])(?:timeout|retries|retry|fallback|exception|rollback|catch)(?=$|[^a-z])/i
const priorityRank = { high: 0, medium: 1, low: 2 }
const distinct = <T>(values: T[]) => [...new Set(values)]
const tokenized = (value: string) => value.replace(/([a-z])([A-Z])/g, '$1 $2')

type FileSignals = NonNullable<ReturnType<SignalsByFile['get']>>
type ImpactLines = Snapshot['lines']

interface ImpactReview {
  change: ImpactChangeWithCoverage
  related: string[]
  edges: string[]
  edited: ImpactLines
  nodeSignals: FileSignals
  isFile: boolean
  affectsFile: boolean
}

function relatedImpact(network: ImpactNetwork, paths: ImpactPath[]) {
  const potential = paths.filter(
    ({ target, confidence }) =>
      confidence === 'inferred' &&
      ['file', 'document', 'test'].includes(network.nodes.get(target)?.kind ?? ''),
  )
  const related = distinct(potential.map(({ target }) => target))
  const edges = distinct(potential.flatMap(({ edges }) => edges))

  return {
    related,
    edges,
    affectsFile: related.some((target) => network.nodes.get(target)?.kind === 'file'),
  }
}

type RiskInput = Pick<ImpactRisk, 'reason' | 'title' | 'priority' | 'evidence'> &
  Partial<Pick<ImpactRisk, 'affected' | 'edges'>>

function riskWriter(
  { change, related, edges }: ImpactReview,
  risks: ImpactRisk[],
  key: EvidenceKey,
) {
  function add({
    reason,
    title,
    priority,
    evidence,
    affected = related,
    edges: riskEdges = edges,
  }: RiskInput) {
    risks.push({
      id: key('risk', change.id, reason),
      title,
      reason,
      priority,
      confidence: 'inferred',
      changes: [change.id],
      affected: affected.slice(0, 12),
      edges: riskEdges.slice(0, 20),
      evidence: evidence.slice(0, 6),
      coverage: change.coverage,
    })
  }

  return add
}

type AddRisk = ReturnType<typeof riskWriter>
function editedSignals({ change, edited, nodeSignals }: ImpactReview) {
  const matching = (pattern: RegExp) =>
    edited
      .filter(({ text }) => pattern.test(tokenized(text)))
      .slice(0, 4)
      .map(({ line, version, text }) => ({
        source: change.source,
        line,
        version,
        text: safeLabel(text.trim(), 160),
      }))
  const providers = nodeSignals.filter(
    ({ type, role }) => type === 'endpoint' && role === 'provider',
  )
  const callers = nodeSignals.filter(({ type, role }) => type === 'endpoint' && role === 'consumer')
  const tables = nodeSignals.filter(({ type, role }) => type === 'table' && role === 'schema')
  const authorizationLines = matching(authorization)
  const dataLines = matching(dataContract)
  const failureLines = matching(errorHandling)
  const evidenceFor = (matches: ImpactEvidence[]) => (matches.length ? matches : change.evidence)

  return { providers, callers, tables, authorizationLines, dataLines, failureLines, evidenceFor }
}

type Edits = ReturnType<typeof editedSignals>

function ruleChanges({ change }: ImpactReview, edits: Edits, add: AddRisk) {
  const { authorizationLines, dataLines, tables, evidenceFor } = edits
  if (authorizationLines.length || authorization.test(tokenized(change.source)))
    add({
      reason: 'authorization-changed',
      title: 'Regras de acesso podem mudar',
      priority: 'high',
      evidence: evidenceFor(authorizationLines),
    })
  if (tables.length || dataLines.length || dataContract.test(tokenized(change.source))) {
    const priority = tables.length ? 'high' : 'medium'
    add({
      reason: 'data-contract-changed',
      title: 'Estrutura ou contrato de dados pode afetar operações',
      priority,
      evidence: tables.length ? tables.map(({ evidence }) => evidence) : evidenceFor(dataLines),
    })
  }
}

function consumerChanges(
  { change, related, isFile, affectsFile }: ImpactReview,
  edits: Edits,
  add: AddRisk,
) {
  const { providers, callers, tables, failureLines } = edits
  if (providers.length || callers.length) {
    add({
      reason: 'endpoint-contract-changed',
      title: 'Chamadas HTTP podem mudar de comportamento',
      priority: related.length && providers.length ? 'high' : 'medium',
      evidence: [...providers, ...callers].map(({ evidence }) => evidence),
    })
  }
  if (failureLines.length)
    add({
      reason: 'failure-handling-changed',
      title: 'Falhas e novas tentativas podem seguir outro caminho',
      priority: 'medium',
      evidence: failureLines,
    })
  if (affectsFile && !providers.length && !tables.length)
    add({
      reason: 'downstream-dependencies',
      title: 'Arquivos dependentes podem ser afetados',
      priority: 'medium',
      evidence: change.evidence,
    })
  if (isFile && !change.coverage.tests.length)
    add({
      reason: 'test-link-unseen',
      title: 'A análise não encontrou testes associados à mudança',
      priority: 'low',
      evidence: change.evidence,
      affected: [],
      edges: [],
    })
}

function rankRisks(risks: ImpactRisk[], changes: ImpactChangeWithCoverage[], relevance: Relevance) {
  const changeById = new Map(changes.map((change) => [change.id, change]))
  const score = (risk: ImpactRisk) =>
    relevance(
      [changeById.get(risk.changes[0])?.source, ...risk.evidence.map(({ text }) => text)].join(' '),
    )
  return risks.sort(
    (left, right) =>
      priorityRank[left.priority] - priorityRank[right.priority] ||
      score(right) - score(left) ||
      left.id.localeCompare(right.id),
  )
}

interface ImpactInputs {
  changes: ImpactChangeWithCoverage[]
  network: ImpactNetwork
  impactPaths: ImpactPath[]
  signals: SignalsByFile
  snapshots: Snapshot[]
}

/** Rank regression hypotheses supported by patch evidence and impact paths. */
export function buildImpactRisks(
  { changes, network, impactPaths, signals, snapshots }: ImpactInputs,
  relevance: Relevance,
  key: EvidenceKey,
) {
  const risks: ImpactRisk[] = []
  const pathsByChange = Map.groupBy(impactPaths, ({ change }) => change)
  const patchesByNode = Map.groupBy(
    snapshots.filter(({ version }) => version !== 'workspace'),
    ({ file }) => file.id,
  )
  for (const change of changes) {
    const node = change.nodeId ? network.nodes.get(change.nodeId) : undefined
    if (!node || !['file', 'document'].includes(node.kind)) continue
    const paths = pathsByChange.get(change.id) ?? []
    const nodeSignals = signals.get(change.nodeId) ?? []
    const edited = (patchesByNode.get(change.nodeId) ?? []).flatMap(({ lines }) =>
      lines.filter(({ edited }) => edited),
    )

    const review: ImpactReview = {
      change,
      ...relatedImpact(network, paths),
      edited,
      nodeSignals,
      isFile: node.kind === 'file',
    }
    const add = riskWriter(review, risks, key)
    const edits = editedSignals(review)
    ruleChanges(review, edits, add)
    consumerChanges(review, edits, add)
  }
  return rankRisks(risks, changes, relevance)
}
