import type { EvidenceGap } from '../evidence-types.js'
import { importCandidates } from '../impact-signals.js'
import {
  distinct,
  type IndexedFile,
  type IndexedSignal,
  projectPath,
  type RuleEvidence,
} from '../intelligence-evidence.js'
import { type IndexedRepository, inside } from '../intelligence-git.js'
import type {
  Contradiction,
  GraphBuilder,
  KnowledgeProvenance,
  NodeIndex,
} from '../intelligence-graph.js'
import type { ConfirmedFinding } from '../intelligence-history.js'
import { itemId } from '../intelligence-store.js'

/** Keep the exact file hash and optional line range as evidence provenance. */
export function fileFact(file: IndexedFile, line?: number, endLine?: number): KnowledgeProvenance {
  return { kind: 'workspace-file', source: file.source, hash: file.hash, line, endLine }
}

interface FileContext {
  file: IndexedFile
  id: string | null | undefined
  repo: IndexedRepository | undefined
  graph: GraphBuilder
  files: NodeIndex
  gaps: EvidenceGap[]
}

function linkImport(
  { files, file, id, repo, gaps, graph }: FileContext,
  value: string,
  line: number,
  evidence: KnowledgeProvenance,
) {
  const { edge } = graph
  const matches = distinct(importCandidates(value, file.source, repo?.path ?? '.')).filter(
    (candidate) =>
      candidate !== file.source && projectPath(candidate) === candidate && files.has(candidate),
  )
  if (matches.length === 1 && matches[0])
    edge(file.kind === 'test' ? 'test-references' : 'imports', id, files.get(matches[0]), {
      provenance: evidence,
      confidence: 'inferred',
    })
  if (matches.length > 1) gaps.push({ code: 'ambiguous-local-import', source: file.source, line })
}

function linkSignal(context: FileContext, signal: IndexedSignal) {
  const {
    file,
    id,
    repo,
    graph: { node, edge },
  } = context
  const { type, value, role, line, startLine, endLine } = signal
  const evidence = fileFact(file, startLine ?? line, endLine)
  switch (type) {
    case 'import':
      return linkImport(context, value, line, evidence)
    case 'symbol': {
      const symbol = node('symbol', [file.source, value], value, { provenance: evidence })
      return edge('declares', id, symbol, { provenance: evidence })
    }
    case 'endpoint': {
      const endpoint = node('endpoint', [value], value, { provenance: evidence })
      const kind = { consumer: 'calls', provider: 'serves', document: 'documents' }[role]
      if (kind)
        edge(kind, id, endpoint, {
          provenance: evidence,
          confidence: role === 'consumer' ? 'inferred' : 'observed',
        })
      return
    }
    case 'table': {
      const table = node('table-reference', [repo?.path, value], value, { provenance: evidence })
      const kind = { read: 'reads-from', write: 'writes-to', schema: 'defines-table' }[role]
      if (kind)
        edge(kind, id, table, {
          provenance: evidence,
          confidence: role === 'schema' ? 'observed' : 'inferred',
        })
    }
  }
}

/** Connect the signals, document excerpts and dependencies from one indexed file. */
export function addIndexedFile(
  file: IndexedFile,
  {
    files,
    repos,
    graph,
    gaps,
  }: { files: NodeIndex; repos: IndexedRepository[]; graph: GraphBuilder; gaps: EvidenceGap[] },
) {
  const { node, edge } = graph
  const id = files.get(file.source)
  const repo = repos.find(({ path }) => inside(path, file.source))
  const context = { file, id, repo, graph, files, gaps }
  for (const signal of file.signals) linkSignal(context, signal)
  for (const { summary, line, endLine } of file.excerpts) {
    const evidence = fileFact(file, line, endLine)
    const excerpt = node('document-excerpt', [file.source, line], file.source, {
      summary,
      provenance: evidence,
    })
    edge('contains', id, excerpt, { provenance: evidence })
  }
  for (const { name, constraint, field } of file.dependencies) {
    const evidence = { ...fileFact(file), field: field + '.' + name }
    const dependency = node('dependency', [name], name, { provenance: evidence })
    const requirement = node('dependency-requirement', [file.source, field, name], name, {
      constraint,
      provenance: evidence,
    })
    edge('requires', id, requirement, { provenance: evidence })
    edge('references-package', requirement, dependency, { provenance: evidence })
  }
}

function canonical(value: string) {
  return value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
}

type Claim = Contradiction['alternatives'][number]
type Assertions = Map<
  string,
  { subject: string; scope: string; claims: (Claim & { invariant: string })[] }
>

function addRule(rule: RuleEvidence, files: NodeIndex, findings: NodeIndex, graph: GraphBuilder) {
  const { node, edge } = graph
  const {
    subject,
    statement,
    value,
    scope,
    source,
    sourceHash,
    origin,
    revision,
    line,
    field,
    expires,
    reportHash,
    finding,
    reviewedAt,
  } = rule
  const provenance = {
    kind: origin,
    source,
    sourceHash,
    hash: revision,
    line,
    field,
    expires,
    reportHash,
    finding,
    reviewedAt,
  }
  const id = node(
    'rule',
    [origin, subject, scope, source, value, reportHash, finding, field, line, statement],
    subject,
    { summary: statement, value, scope, provenance },
  )
  if (files.has(source)) edge('declares-rule', files.get(source), id, { provenance })
  if (reportHash) edge('derived-from', id, findings.get(reportHash + finding), { provenance })
  return { id, provenance }
}

function addContradictions(assertions: Assertions, { node, edge }: GraphBuilder) {
  const contradictions: Contradiction[] = []
  for (const [identity, { subject, scope, claims }] of assertions) {
    const first = claims[0]
    if (!first || distinct(claims.map(({ invariant }) => invariant)).length < 2) continue
    const id = itemId('contradiction', identity)
    const alternatives = claims.map(({ id, value, provenance }) => ({ id, value, provenance }))
    contradictions.push({ id, subject, scope, status: 'open', alternatives })
    const conflict = node('contradiction', [identity], subject, {
      scope,
      provenance: first.provenance,
    })
    for (const claim of claims)
      edge('disagrees-on', conflict, claim.id, { provenance: claim.provenance })
  }
  return contradictions
}

/** Attribute reviewed findings, explicit rules and contradictory claims to their sources. */
export function addRules(
  rules: RuleEvidence[],
  history: ConfirmedFinding[],
  files: NodeIndex,
  graph: GraphBuilder,
) {
  const { node } = graph
  const assertions: Assertions = new Map()
  const findings = new Map<string, string | null>()
  for (const item of history) {
    const { title, origin, summary, version, ...provenance } = item
    const id = node('finding', [item.reportHash, item.finding], title, {
      summary,
      version,
      provenance: { kind: origin, ...provenance },
    })
    findings.set(item.reportHash + item.finding, id)
  }
  for (const rule of rules) {
    const { id, provenance } = addRule(rule, files, findings, graph)
    const { subject, scope, value } = rule
    if (!value || !id) continue
    const normalizedSubject = canonical(subject)
    const normalizedScope = canonical(scope)
    const identity = JSON.stringify([normalizedSubject, normalizedScope])
    const assertion = assertions.get(identity) ?? {
      subject: normalizedSubject,
      scope: normalizedScope,
      claims: [],
    }
    assertion.claims.push({ id, invariant: canonical(value), value, provenance })
    assertions.set(identity, assertion)
  }
  return addContradictions(assertions, graph)
}
