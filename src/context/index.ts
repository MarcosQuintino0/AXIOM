import { realpath, stat } from 'node:fs/promises'
import path from 'node:path'

import type {
  EvidenceGap,
  FileChange,
  MissionMode,
  MissionSources,
  RepositoryEvidence,
  TicketEvidence,
  TicketInput,
} from './evidence-types.js'
import { gitEvidence } from './git.js'
import { safeLabel } from './safety.js'
import type { SourceCacheStats, SourceExcerpt, SourceProvenance } from './sources.js'
import { isTest, sourceEvidence, words } from './sources.js'
import type { ZohoConfig, ZohoProvenance } from './zoho.js'
import { readZohoTicket } from './zoho.js'

interface TestLink {
  source: string
  test: string
  reason: string
}

interface ChangeRisk {
  source: string
  reason: string
}

interface ContextProvenance {
  files: SourceProvenance[]
  repositories: RepositoryEvidence[]
  cache: SourceCacheStats
  ticket?: { system: 'mission' } | (ZohoProvenance & { localFields: boolean })
}

export interface ContextEvidence {
  mode: MissionMode
  ticket?: TicketEvidence
  excerpts: SourceExcerpt[]
  changes: FileChange[]
  testLinks: TestLink[]
  risks: ChangeRisk[]
  gaps: EvidenceGap[]
  provenance: ContextProvenance
  truncated?: true
}

interface ContextOptions {
  mission?: MissionSources
  root?: string
  query?: unknown
  limit?: number
  cacheDir?: unknown
  zoho?: ZohoConfig
}

const defaultLimit = 12_000
const riskPatterns: [string, RegExp][] = [
  [
    'authorization-changed',
    /\b(?:auth(?:entication|orization)?|permission|policy|role|session|guard)\b/i,
  ],
  [
    'data-contract-changed',
    /\b(?:migration|schema|validation|validator|serializer|contract|openapi)\b/i,
  ],
  ['failure-path-changed', /\b(?:timeout|retry|fallback|exception|rollback|catch)\b/i],
]

function ticketFields(value: TicketInput | undefined): TicketEvidence | undefined {
  if (!value || typeof value !== 'object') return undefined
  const entry = {
    id: safeLabel(value.id, 100),
    title: safeLabel(value.title, 220),
    description: safeLabel(value.description, 1600),
    acceptanceCriteria: Array.isArray(value.acceptanceCriteria)
      ? value.acceptanceCriteria
          .slice(0, 12)
          .map((criterion: unknown) => safeLabel(criterion, 360))
          .filter(Boolean)
      : [],
  }
  return Object.values(entry).some((value) => value.length) ? entry : undefined
}

function mergeTicket(
  local: TicketEvidence | undefined,
  remote: TicketEvidence | undefined,
): TicketEvidence | undefined {
  if (!local || !remote) return local ?? remote
  return {
    id: local.id || remote.id,
    title: local.title || remote.title,
    description: local.description || remote.description || '',
    acceptanceCriteria: local.acceptanceCriteria.length
      ? local.acceptanceCriteria
      : remote.acceptanceCriteria,
  }
}

function fileStem(source: string) {
  return path.posix
    .basename(source)
    .replace(/\.[^.]+$/, '')
    .replace(/(?:^|[._-])(?:tests?|specs?|e2e)(?=[._-]|$)/gi, '')
    .replace(/[-_.]+/g, '')
    .toLowerCase()
}

function testEvidence(excerpts: SourceExcerpt[], changes: FileChange[], files: SourceProvenance[]) {
  const tests = new Set(files.filter(({ kind }) => kind === 'test').map(({ source }) => source))
  for (const change of changes)
    if (isTest(change.source) && change.status !== 'D') tests.add(change.source)
  const subjects = new Set([
    ...excerpts.filter(({ kind }) => kind === 'source').map(({ source }) => source),
    ...changes.filter(({ source }) => !isTest(source)).map(({ source }) => source),
  ])
  const links = []
  for (const source of subjects) {
    const stem = fileStem(source)
    if (stem.length < 3 || ['index', 'main', 'app', 'config', 'utils', 'helpers'].includes(stem))
      continue
    for (const test of tests) {
      if (fileStem(test) === stem) links.push({ source, test, reason: 'matching-file-stem' })
    }
  }
  return { links, tests: tests.size }
}

function changesRisks(changes: FileChange[], links: TestLink[]) {
  const linked = new Set(links.map(({ source }) => source))
  return changes
    .filter(({ source }) => !isTest(source))
    .flatMap((change) => {
      const changedLines = change.hunks.flatMap(({ text }) =>
        text.split('\n').filter((line) => /^[+-]/.test(line)),
      )
      const text = `${change.source}\n${changedLines.join('\n')}`
      const results = riskPatterns
        .filter(([, pattern]) => pattern.test(text))
        .map(([reason]) => ({ source: change.source, reason }))
      if (!linked.has(change.source))
        results.push({ source: change.source, reason: 'change-without-linked-test' })
      return results
    })
}

function contextBudget(context: ContextEvidence, limit: number) {
  const compact: ContextEvidence = {
    mode: context.mode,
    excerpts: [],
    changes: [],
    testLinks: [],
    risks: [],
    gaps: [],
    provenance: { files: [], repositories: [], cache: context.provenance.cache },
    truncated: true,
  }
  const fits = () => JSON.stringify(compact).length <= limit
  function append<T>(list: T[], item: T) {
    list.push(item)
    if (fits()) return true
    list.pop()
    return false
  }

  return { compact, fits, append }
}

type ContextBudget = ReturnType<typeof contextBudget>

function fitTicket(context: ContextEvidence, { compact, fits, append }: ContextBudget) {
  if (context.ticket) {
    compact.ticket = context.ticket
    if (!fits()) {
      compact.ticket = {
        id: context.ticket.id,
        title: context.ticket.title.slice(0, 100),
        acceptanceCriteria: [],
      }
      for (const criterion of context.ticket.acceptanceCriteria)
        append(compact.ticket.acceptanceCriteria, criterion)
      if (!fits()) delete compact.ticket
    }
  }
  if (context.provenance.ticket) {
    compact.provenance.ticket = context.provenance.ticket
    if (!fits()) delete compact.provenance.ticket
  }
}

function fitChange(change: FileChange, { compact, append }: ContextBudget) {
  if (append(compact.changes, change)) return
  const summary: FileChange = { ...change, hunks: [] }
  for (const hunk of change.hunks)
    summary.hunks.push({
      ...hunk,
      text: hunk.text.split('\n').slice(0, 2).join('\n').slice(0, 260),
    })
  if (!append(compact.changes, summary)) append(compact.changes, { ...summary, hunks: [] })
}

// Keep excerpts, changes and linked tests interleaved so long files cannot consume the entire budget.
function fitRows(context: ContextEvidence, budget: ContextBudget) {
  const { compact, append } = budget
  const count = Math.max(
    context.excerpts.length,
    context.changes.length,
    context.testLinks.length,
    context.risks.length,
  )
  for (let index = 0; index < count; index++) {
    const excerpt = context.excerpts[index]
    const change = context.changes[index]
    if (excerpt && !append(compact.excerpts, excerpt)) {
      const firstLine = (excerpt.text.split('\n')[0] ?? '').slice(0, 180)
      append(compact.excerpts, { ...excerpt, endLine: excerpt.startLine, text: firstLine })
    }

    if (change) fitChange(change, budget)
    const testLink = context.testLinks[index]
    const risk = context.risks[index]
    if (testLink) append(compact.testLinks, testLink)
    if (risk) append(compact.risks, risk)
  }
}

function fitContext(context: ContextEvidence, limit: number): Partial<ContextEvidence> {
  if (JSON.stringify(context).length <= limit) return context
  const budget = contextBudget(context, limit)
  const { compact, fits, append } = budget
  if (!fits()) return limit >= 18 ? { truncated: true } : {}
  fitTicket(context, budget)
  for (const gap of context.gaps.slice(0, 4)) append(compact.gaps, gap)
  for (const repo of context.provenance.repositories) append(compact.provenance.repositories, repo)

  fitRows(context, budget)
  const retained = new Set(compact.excerpts.map(({ source }) => source))
  for (const file of context.provenance.files)
    if (retained.has(file.source)) append(compact.provenance.files, file)
  for (const gap of context.gaps.slice(4)) append(compact.gaps, gap)
  return compact
}

type RankedWindow = Awaited<ReturnType<typeof sourceEvidence>>['excerpts'][number]

function windowKey(source: string, line: number) {
  return line + ':' + source
}

function missingLine(excerpt: SourceExcerpt, original: RankedWindow, retained: Set<string>) {
  const { source, startLine, endLine } = excerpt
  if (excerpt.text !== original.text) {
    const first = original.text.split('\n')[0] ?? ''
    return excerpt.text !== first || original.clipped?.resumeLine === startLine
      ? startLine
      : startLine + 1
  }
  if (original.clipped) return original.clipped.resumeLine
  if (original.continues && !retained.has(windowKey(source, endLine + 1))) return endLine + 1
  return undefined
}

// Spend only spare characters on hints. An annotation must never displace evidence or provenance.
function annotateCuts(context: Partial<ContextEvidence>, windows: RankedWindow[], limit: number) {
  const rows = context.excerpts
  if (!rows?.length) return context
  const lookup = new Map(windows.map((item) => [windowKey(item.source, item.startLine), item]))
  const retained = new Set(rows.map((item) => windowKey(item.source, item.startLine)))
  let remaining = limit - JSON.stringify(context).length
  for (const row of rows) {
    const original = lookup.get(windowKey(row.source, row.startLine))
    if (!original) continue
    const line = missingLine(row, original, retained)
    if (line === undefined) continue
    const clipped = { resumeLine: line }
    const extra = JSON.stringify({ clipped }).length - 1
    if (extra > remaining) continue
    row.clipped = clipped
    remaining -= extra
  }
  return context
}

type ScopedMission = MissionSources & { mode: MissionMode }

function validateMission(mission: MissionSources | undefined): asserts mission is ScopedMission {
  if (!mission || (mission.mode !== 'ticket' && mission.mode !== 'explore'))
    throw new TypeError('mission.mode must be ticket or explore')
}

async function resolveWorkspace(root: string | undefined, limit: number) {
  if (typeof root !== 'string' || !path.isAbsolute(root))
    throw new TypeError('root must be an absolute directory')
  if (!Number.isSafeInteger(limit) || limit < 2)
    throw new RangeError('limit must be an integer of at least 2 characters')
  const workspace = await realpath(root)
  if (!(await stat(workspace)).isDirectory())
    throw new TypeError('root must be an absolute directory')

  return workspace
}

async function resolveTicket(
  mission: ScopedMission,
  zoho: ZohoConfig | undefined,
  gaps: EvidenceGap[],
) {
  const remote =
    mission.mode === 'ticket' ? await readZohoTicket(zoho, mission.ticket?.zohoItemId) : {}
  if (remote.gap) gaps.push({ code: remote.gap })
  const local = ticketFields(mission.ticket)
  const ticket = mergeTicket(local, remote.ticket)
  if (mission.mode === 'ticket') {
    if (!ticket) gaps.push({ code: 'ticket-context-missing' })
    if (!ticket?.acceptanceCriteria.length) gaps.push({ code: 'acceptance-criteria-missing' })
  }

  let provenance: ContextProvenance['ticket']
  if (local) provenance = { system: 'mission' }
  if (remote.provenance) provenance = { ...remote.provenance, localFields: Boolean(local) }
  return { ticket, provenance }
}

function searchTerms(query: unknown, mission: ScopedMission, ticket: TicketEvidence | undefined) {
  const criteria = ticket?.acceptanceCriteria.join(' ') ?? ''
  return new Set(
    words(
      [query, mission.prompt, ticket?.title, criteria, ticket?.description]
        .map((value) => safeLabel(value, 4000))
        .join(' '),
    ).slice(0, 150),
  )
}

function uniqueGaps(gaps: EvidenceGap[]) {
  gaps.sort(
    (left, right) =>
      left.code.localeCompare(right.code) || (left.source ?? '').localeCompare(right.source ?? ''),
  )
  return [...new Map(gaps.map((gap) => [JSON.stringify(gap), gap])).values()]
}

/** Collect scoped ticket, source, and Git evidence within a serialized size budget. */
export async function buildContext({
  mission,
  root,
  query,
  limit = defaultLimit,
  cacheDir,
  zoho,
}: ContextOptions = {}) {
  validateMission(mission)
  const workspace = await resolveWorkspace(root, limit)
  const gaps: EvidenceGap[] = []
  const { ticket, provenance: ticketOrigin } = await resolveTicket(mission, zoho, gaps)
  const terms = searchTerms(query, mission, ticket)
  const relevance = (input: string) => words(input).filter((word) => terms.has(word)).length
  const [fileResult, gitResult] = await Promise.all([
    sourceEvidence(workspace, mission, terms, { cacheDir, gaps }),
    gitEvidence(workspace, mission.repositories, relevance, gaps),
  ])
  const { changes, provenance: repositories } = gitResult
  const { excerpts, provenance: files, cacheInfo } = fileResult
  const { links: testLinks, tests } = testEvidence(excerpts, changes, files)
  if (!files.length && !changes.length) gaps.push({ code: 'source-evidence-missing' })
  if (!tests) gaps.push({ code: 'existing-tests-unseen' })
  if (mission.mode === 'ticket' && !repositories.length) gaps.push({ code: 'git-evidence-missing' })

  const provenance: ContextProvenance = { files, repositories, cache: cacheInfo }
  if (ticketOrigin) provenance.ticket = ticketOrigin
  const fitted = fitContext(
    {
      mode: mission.mode,
      ...(ticket ? { ticket } : {}),
      excerpts: excerpts.map(({ score: _score, clipped: _cut, continues: _more, ...row }) => row),
      changes,
      testLinks,
      risks: changesRisks(changes, testLinks),
      gaps: uniqueGaps(gaps),
      provenance,
    },
    limit,
  )
  return annotateCuts(fitted, excerpts, limit)
}
