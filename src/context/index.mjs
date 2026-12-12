import { realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { gitEvidence } from './git.mjs'
import { safeLabel } from './safety.mjs'
import { isTest, sourceEvidence, words } from './sources.mjs'
import { readZohoTicket } from './zoho.mjs'

const defaultLimit = 12_000
const riskPatterns = [
  ['authorization-changed', /\b(?:auth(?:entication|orization)?|permission|policy|role|session|guard)\b/i],
  ['data-contract-changed', /\b(?:migration|schema|validation|validator|serializer|contract|openapi)\b/i],
  ['failure-path-changed', /\b(?:timeout|retry|fallback|exception|rollback|catch)\b/i],
]

function ticketFields(value) {
  if (!value || typeof value !== 'object') return undefined
  const entry = {
    id: safeLabel(value.id, 100),
    title: safeLabel(value.title, 220),
    description: safeLabel(value.description, 1600),
    acceptanceCriteria: Array.isArray(value.acceptanceCriteria)
      ? value.acceptanceCriteria
          .slice(0, 12)
          .map((criterion) => safeLabel(criterion, 360))
          .filter(Boolean)
      : [],
  }
  return Object.values(entry).some((value) => value.length) ? entry : undefined
}

function mergeTicket(local, remote) {
  if (!local || !remote) return local ?? remote
  return {
    id: local.id || remote.id,
    title: local.title || remote.title,
    description: local.description || remote.description,
    acceptanceCriteria: local.acceptanceCriteria.length
      ? local.acceptanceCriteria
      : remote.acceptanceCriteria,
  }
}

function fileStem(source) {
  return path.posix
    .basename(source)
    .replace(/\.[^.]+$/, '')
    .replace(/(?:^|[._-])(?:tests?|specs?|e2e)(?=[._-]|$)/gi, '')
    .replace(/[-_.]+/g, '')
    .toLowerCase()
}

function testEvidence(excerpts, changes, files) {
  const tests = new Set(files.filter(({ kind }) => kind === 'test').map(({ source }) => source))
  for (const change of changes) if (isTest(change.source) && change.status !== 'D') tests.add(change.source)
  const subjects = new Set([
    ...excerpts.filter(({ kind }) => kind === 'source').map(({ source }) => source),
    ...changes.filter(({ source }) => !isTest(source)).map(({ source }) => source),
  ])
  const links = []
  for (const source of subjects) {
    const stem = fileStem(source)
    if (stem.length < 3 || ['index', 'main', 'app', 'config', 'utils', 'helpers'].includes(stem)) continue
    for (const test of tests) {
      if (fileStem(test) === stem) links.push({ source, test, reason: 'matching-file-stem' })
    }
  }
  return { links, tests: tests.size }
}

function changesRisks(changes, links) {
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

function fitContext(context, limit) {
  if (JSON.stringify(context).length <= limit) return context
  const compact = {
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
  if (!fits()) return limit >= 18 ? { truncated: true } : {}
  function append(list, item) {
    list.push(item)
    if (fits()) return true
    list.pop()
    return false
  }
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
  for (const gap of context.gaps.slice(0, 4)) append(compact.gaps, gap)
  for (const repo of context.provenance.repositories) append(compact.provenance.repositories, repo)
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
      const firstLine = excerpt.text.split('\n')[0].slice(0, 180)
      append(compact.excerpts, { ...excerpt, endLine: excerpt.startLine, text: firstLine })
    }
    if (change && !append(compact.changes, change)) {
      const summary = { ...change, hunks: [] }
      for (const hunk of change.hunks)
        summary.hunks.push({ ...hunk, text: hunk.text.split('\n').slice(0, 2).join('\n').slice(0, 260) })
      if (!append(compact.changes, summary)) append(compact.changes, { ...summary, hunks: [] })
    }
    if (context.testLinks[index]) append(compact.testLinks, context.testLinks[index])
    if (context.risks[index]) append(compact.risks, context.risks[index])
  }
  const retained = new Set(compact.excerpts.map(({ source }) => source))
  for (const file of context.provenance.files)
    if (retained.has(file.source)) append(compact.provenance.files, file)
  for (const gap of context.gaps.slice(4)) append(compact.gaps, gap)
  return compact
}

export async function buildContext({ mission, root, query, limit = defaultLimit, cacheDir, zoho } = {}) {
  if (!mission || !['ticket', 'explore'].includes(mission.mode))
    throw new TypeError('mission.mode must be ticket or explore')
  if (typeof root !== 'string' || !path.isAbsolute(root))
    throw new TypeError('root must be an absolute directory')
  if (!Number.isSafeInteger(limit) || limit < 2)
    throw new RangeError('limit must be an integer of at least 2 characters')
  const workspace = await realpath(root)
  if (!(await stat(workspace)).isDirectory()) throw new TypeError('root must be an absolute directory')
  const gaps = []
  const remote = mission.mode === 'ticket' ? await readZohoTicket(zoho, mission.ticket?.zohoItemId) : {}
  if (remote.gap) gaps.push({ code: remote.gap })
  const local = ticketFields(mission.ticket)
  const ticket = mergeTicket(local, remote.ticket)
  if (mission.mode === 'ticket') {
    if (!ticket) gaps.push({ code: 'ticket-context-missing' })
    if (!ticket?.acceptanceCriteria.length) gaps.push({ code: 'acceptance-criteria-missing' })
  }
  const criteria = ticket?.acceptanceCriteria.join(' ') ?? ''
  const terms = new Set(
    words(
      [query, mission.prompt, ticket?.title, criteria, ticket?.description]
        .map((value) => safeLabel(value, 4000))
        .join(' '),
    ).slice(0, 150),
  )
  const relevance = (input) => words(input).filter((word) => terms.has(word)).length
  const [fileResult, gitResult] = await Promise.all([
    sourceEvidence(workspace, mission, terms, cacheDir, gaps),
    gitEvidence(workspace, mission.repositories, relevance, gaps),
  ])
  const { changes, provenance: repositories } = gitResult
  const { excerpts, provenance: files, cacheInfo } = fileResult
  const { links: testLinks, tests } = testEvidence(excerpts, changes, files)
  if (!files.length && !changes.length) gaps.push({ code: 'source-evidence-missing' })
  if (!tests) gaps.push({ code: 'existing-tests-unseen' })
  if (mission.mode === 'ticket' && !repositories.length) gaps.push({ code: 'git-evidence-missing' })
  gaps.sort(
    (left, right) =>
      left.code.localeCompare(right.code) || (left.source ?? '').localeCompare(right.source ?? ''),
  )
  const uniqueGaps = [...new Map(gaps.map((gap) => [JSON.stringify(gap), gap])).values()]
  const provenance = { files, repositories, cache: cacheInfo }
  if (local) provenance.ticket = { system: 'mission' }
  if (remote.provenance) provenance.ticket = { ...remote.provenance, localFields: Boolean(local) }
  return fitContext(
    {
      mode: mission.mode,
      ...(ticket ? { ticket } : {}),
      excerpts: excerpts.map(({ score, ...excerpt }) => excerpt),
      changes,
      testLinks,
      risks: changesRisks(changes, testLinks),
      gaps: uniqueGaps,
      provenance,
    },
    limit,
  )
}
