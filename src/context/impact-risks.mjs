import { safeLabel } from './safety.mjs'

const authorization = /(?:^|[^a-z])(?:auth(?:entication|orization)?|authorize|permission|access[ _-]?control|acl|rbac|roles?|polic(?:y|ies)|session|middleware|guards?)(?=$|[^a-z])/i
const dataContract = /(?:^|[^a-z])(?:migrations?|schema|validat(?:e|ion|or)|serializ(?:e|er|ation)|contracts?|openapi|transaction)(?=$|[^a-z])/i
const errorHandling = /(?:^|[^a-z])(?:timeout|retries|retry|fallback|exception|rollback|catch)(?=$|[^a-z])/i
const priorityRank = { high: 0, medium: 1, low: 2 }
const distinct = (values) => [...new Set(values)]
const tokenized = (value) => value.replace(/([a-z])([A-Z])/g, '$1 $2')

export function buildImpactRisks(changes, network, impactPaths, signals, snapshots, relevance, key) {
  const risks = []
  const pathsByChange = Map.groupBy(impactPaths, ({ change }) => change)
  const patchesByNode = Map.groupBy(snapshots.filter(({ version }) => version !== 'workspace'), ({ file }) => file.id)
  for (const change of changes) {
    if (!['file', 'document'].includes(network.nodes.get(change.nodeId).kind)) continue
    const paths = pathsByChange.get(change.id) ?? []
    const potential = paths.filter(({ target, confidence }) =>
      confidence === 'inferred' && ['file', 'document', 'test'].includes(network.nodes.get(target).kind),
    )
    const related = distinct(potential.map(({ target }) => target))
    const edges = distinct(potential.flatMap(({ edges }) => edges))
    const nodeSignals = signals.get(change.nodeId) ?? []
    const edited = (patchesByNode.get(change.nodeId) ?? []).flatMap(({ lines }) => lines.filter(({ edited }) => edited))
    const matching = (pattern) =>
      edited.filter(({ text }) => pattern.test(tokenized(text))).slice(0, 4).map(({ line, version, text }) => ({
        source: change.source, line, version, text: safeLabel(text.trim(), 160),
      }))
    function add(reason, title, priority, evidence, affected = related, riskEdges = edges) {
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
    const providers = nodeSignals.filter(({ type, role }) => type === 'endpoint' && role === 'provider')
    const callers = nodeSignals.filter(({ type, role }) => type === 'endpoint' && role === 'consumer')
    const tables = nodeSignals.filter(({ type, role }) => type === 'table' && role === 'schema')
    const authorizationLines = matching(authorization)
    const dataLines = matching(dataContract)
    const failureLines = matching(errorHandling)
    const evidenceFor = (matches) => matches.length ? matches : change.evidence
    if (authorizationLines.length || authorization.test(tokenized(change.source)))
      add('authorization-changed', 'Regras de acesso podem mudar', 'high', evidenceFor(authorizationLines))
    if (tables.length || dataLines.length || dataContract.test(tokenized(change.source))) {
      const priority = tables.length ? 'high' : 'medium'
      add('data-contract-changed', 'Estrutura ou contrato de dados pode afetar operações', priority,
        tables.length ? tables.map(({ evidence }) => evidence) : evidenceFor(dataLines))
    }
    if (providers.length || callers.length) {
      add('endpoint-contract-changed', 'Chamadas HTTP podem mudar de comportamento', related.length && providers.length ? 'high' : 'medium',
        [...providers, ...callers].map(({ evidence }) => evidence))
    }
    if (failureLines.length)
      add('failure-handling-changed', 'Falhas e novas tentativas podem seguir outro caminho', 'medium', failureLines)
    if (related.some((target) => network.nodes.get(target).kind === 'file') && !providers.length && !tables.length)
      add('downstream-dependencies', 'Arquivos dependentes podem ser afetados', 'medium', change.evidence)
    if (network.nodes.get(change.nodeId).kind === 'file' && !change.coverage.tests.length)
      add('test-link-unseen', 'A análise não encontrou testes associados à mudança', 'low', change.evidence, [], [])
  }
  const changeById = new Map(changes.map((change) => [change.id, change]))
  const score = (risk) => relevance([
    changeById.get(risk.changes[0]).source,
    ...risk.evidence.map(({ text }) => text),
  ].join(' '))
  return risks.sort((left, right) =>
    priorityRank[left.priority] - priorityRank[right.priority] ||
    score(right) - score(left) ||
    left.id.localeCompare(right.id),
  )
}
