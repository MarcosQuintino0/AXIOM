import { verified } from '../modules/investigation.mjs'
import { distinct, projectPath, tokens } from './intelligence-evidence.mjs'
import { commitsForFiles } from './intelligence-git.mjs'
import { impacts, relevance } from './intelligence-graph.mjs'
import { itemId } from './intelligence-store.mjs'
import { isTest } from './sources.mjs'

const featurePoints = { access: 4, contract: 4, recovery: 3, dependency: 2 }
const explanations = {
  changed: 'O arquivo consta no intervalo Git atual.',
  removed: 'O arquivo foi removido no intervalo atual.',
  access: 'O trecho ou o caminho contém termos ligados a controle de acesso.',
  contract: 'O trecho ou o caminho contém termos ligados ao contrato de dados.',
  recovery: 'O trecho ou o caminho contém termos ligados ao tratamento de falhas.',
  dependency: 'O trecho ou o caminho envolve dependências.',
  interface: 'Uma declaração de rota ou de tabela aparece nas linhas alteradas.',
  downstream: 'Há consumidores ou dependentes encontrados no recorte.',
  history: 'Há achado confirmado do projeto com termos em comum. Sua origem é uma versão identificada.',
  rule: 'Há regra vigente com caminho ou termos em comum.',
}

function changeEvidence(change, lines = change.lines) {
  return lines.length
    ? lines.slice(0, 5).map(({ side, line }) => ({ ...change.provenance, side, line }))
    : [change.provenance]
}

function sharedTerms(node, terms) {
  return tokens([node.label, node.summary ?? ''].join(' ')).filter((word) => terms.has(word)).length
}

export function predictRisk(graph, query, limit, gaps) {
  const terms = new Set(tokens(query))
  const knowledge = graph.nodes.filter(({ kind }) => kind === 'rule' || kind === 'finding')
  const risks = []
  for (const change of graph.nodes.filter(({ kind, label }) => kind === 'change' && !isTest(label))) {
    const source = change.label
    const routes = impacts(graph, change.id)
    const testedBy = distinct(routes.filter(({ kind }) => kind === 'test').map((route) => route.source))
    const downstream = routes.filter(({ kind }) => kind !== 'test').slice(0, 8)
    const current = new Set(change.terms)
    const linked = knowledge.filter((item) => item.provenance.source === source || sharedTerms(item, current) >= 2)
    const rules = linked.filter(({ kind }) => kind === 'rule').slice(0, 3)
    const findings = linked.filter(({ kind }) => kind === 'finding').slice(0, 3)
    const reason = []
    const add = (kind, points, evidence) => reason.push({ kind, points, detail: explanations[kind], evidence })
    add(change.status === 'D' ? 'removed' : 'changed', change.status === 'D' ? 3 : 1, changeEvidence(change))
    for (const { feature, lines } of change.features) add(feature, featurePoints[feature], changeEvidence(change, lines))
    const interfaces = change.signals.filter(({ role }) => role === 'provider' || role === 'schema')
    if (interfaces.length) add('interface', 3, changeEvidence(change, interfaces))
    if (downstream.length) add('downstream', Math.min(3, downstream.length),
      downstream.slice(0, 3).flatMap(({ edges }) => edges.at(-1).provenance.slice(0, 1)))
    if (rules.length) add('rule', 2, rules.map(({ provenance }) => provenance))
    if (findings.length) add('history', 2, findings.map(({ provenance, version }) => ({ ...provenance, version })))
    const score = reason.reduce((total, factor) => total + factor.points, 0)
    const priority = score >= 8 ? 'high' : score >= 4 ? 'medium' : 'low'
    risks.push({
      id: itemId('risk', change.id, change.provenance.base, change.provenance.head),
      title: 'Possível regressão em ' + source, source, priority, score,
      confidence: change.lines.length && (reason.length > 1) ? 'medium' : 'low',
      reasons: reason,
      affected: downstream.map(({ source, edges }) => ({ source, via: edges.map(({ id }) => id) })),
      coverage: { status: 'unknown', linkedTests: testedBy },
      check: rules.length
        ? 'Verificar a regra associada nas versões base e atual e registrar a diferença observada.'
        : 'Comparar o comportamento nas versões base e atual com a mesma massa e verificar os dependentes afetados.',
      relevance: relevance(change, terms, query),
    })
  }
  if (!risks.length) gaps.push({ code: 'predictable-product-change-unavailable' })
  if (risks.some(({ coverage }) => !coverage.linkedTests.length)) gaps.push({ code: 'linked-test-evidence-incomplete' })
  risks.sort((a, b) => b.score - a.score || b.relevance - a.relevance || a.source.localeCompare(b.source))
  return {
    risks: risks.slice(0, limit).map(({ relevance, ...risk }) => risk),
    risksTotal: risks.length,
    scoring: { kind: 'ordinal', version: 1, thresholds: { medium: 4, high: 8 } },
  }
}

function observedRuns(ctx, runIds, gaps) {
  return runIds.flatMap((id) => {
    const run = ctx.state.runs?.find((item) => item.id === id)
    if (!run?.resultHash || !run.checked || !['failed', 'passed'].includes(run.status)) {
      gaps.push({ code: 'diagnosis-run-unverified', source: id })
      return []
    }
    try {
      const result = verified(ctx.dir, run, 'result')
      if (result.status !== run.status) throw Error('Resultado divergente do índice')
      return [{
        kind: 'run-result', run: id, hash: run.resultHash, status: result.status,
        ...(run.replayOf ? { replayOf: run.replayOf } : {}),
        ...(Number.isSafeInteger(result.error?.step) ? { step: result.error.step } : {}),
      }]
    } catch {
      gaps.push({ code: 'diagnosis-run-unverified', source: id })
      return []
    }
  })
}

function compareAreas(graph, requested, query) {
  const terms = new Set(tokens(query))
  const exact = new Set(requested)
  return graph.nodes
    .filter(({ kind }) => kind === 'change')
    .flatMap((change) => {
      const connected = exact.size ? impacts(graph, change.id).filter(({ source }) => exact.has(source)) : []
      const selected = exact.has(change.label)
      const match = relevance(change, terms, query)
      const score = Math.min(10, match) + (selected ? 10 : 0) + (connected.length ? 6 : 0)
      if (!score) return []
      return [{
        source: change.label, score, selected, connected,
        evidence: [...changeEvidence(change), ...connected.slice(0, 3).flatMap(({ edges }) => edges.at(-1).provenance)],
      }]
    })
    .sort((a, b) => b.score - a.score || a.source.localeCompare(b.source))
}

export async function diagnoseCause(ctx, graph, repositories, declared, input, gaps) {
  const { query, limit, runIds, files } = input
  const requested = []
  const allowed = new Set([...declared.keys(), ...graph.nodes.filter(({ kind }) => kind === 'change').map(({ label }) => label)])
  for (const raw of files) {
    const source = projectPath(raw)
    if (source && allowed.has(source)) requested.push(source)
    else gaps.push({ code: 'diagnosis-file-outside-scope' })
  }
  const observations = observedRuns(ctx, runIds, gaps)
  const actualFailure = observations.some(({ status }) => status === 'failed')
  if (!actualFailure) gaps.push({ code: 'diagnosis-observed-failure-unavailable' })
  const areas = compareAreas(graph, requested, query).slice(0, 10)
  // If an explicit list was supplied, avoid substituting unrelated paths on a rejected request.
  const related = files.length && !requested.length ? [] : areas
  const sources = distinct([...requested, ...related.map(({ source }) => source)]).slice(0, 12)
  if (!sources.length) gaps.push({ code: 'diagnosis-relevant-files-unavailable' })
  const commits = await commitsForFiles(repositories, sources, input, gaps)
  if (!commits.length) gaps.push({ code: 'diagnosis-commit-candidates-unavailable' })
  if (!input.knownGood || !input.knownBad) gaps.push({ code: 'diagnosis-runtime-version-bounds-unverified' })
  const areasBySource = new Map(related.map((area) => [area.source, area]))
  const queryTerms = new Set(tokens(query))
  const candidates = commits.map((commit) => {
    const { commit: hash, subject, sources, repository, path, range, time } = commit
    const areaEvidence = sources.flatMap((source) => areasBySource.get(source)?.evidence ?? []).slice(0, 6)
    const areaScore = Math.max(0, ...sources.map((source) => areasBySource.get(source)?.score ?? 4))
    const titleMatch = tokens(subject).filter((term) => queryTerms.has(term)).length
    const score = areaScore + Math.min(6, titleMatch * 2) + Math.min(4, sources.length - 1)
    return {
      id: itemId('candidate', path, hash), kind: 'commit', status: 'hypothesis', commit: hash, subject, repository,
      range, sources, score, confidence: actualFailure && areaScore >= 10 && titleMatch ? 'medium' : 'low',
      factors: { areaMatch: areaScore, subjectTerms: titleMatch, touchedPaths: sources.length },
      evidence: [
        ...sources.map((source) => ({ kind: 'git-commit-path', repository, path, source, commit: hash })),
        ...areaEvidence,
      ],
      check: 'Executar a mesma asserção com a mesma massa neste commit e no seu predecessor local aplicável.',
      time,
    }
  }).sort((a, b) => b.score - a.score || b.time - a.time || a.commit.localeCompare(b.commit))
  if (!candidates.length) {
    for (const area of related) candidates.push({
      id: itemId('candidate', area.source), kind: 'area', status: 'hypothesis', sources: [area.source],
      score: area.score, confidence: 'low', evidence: area.evidence,
      check: 'Localizar a implementação nesse arquivo e repetir a asserção com o mesmo estado inicial.',
    })
  }
  return {
    candidates: candidates.slice(0, limit).map(({ time, ...candidate }) => candidate),
    candidatesTotal: candidates.length, observations,
  }
}
