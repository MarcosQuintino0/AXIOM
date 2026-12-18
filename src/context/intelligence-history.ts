import { lstat, readdir, realpath } from 'node:fs/promises'
import path from 'node:path'

import { digest } from '../core/shared/hash.js'
import type { RunContext } from '../core/types.js'
import type { EvidenceGap } from './evidence-types.js'
import type { RuleEvidence } from './intelligence-evidence.js'
import { text } from './intelligence-evidence.js'
import { verifyEvidence } from './library-integrity.js'
import { assessReviewContinuity, readReviewCheckpoint } from './review-continuity.js'
import { currentReview } from './review-verification.js'
import { boundedText, isRecord, scopedPath } from './safety.js'

export interface ConfirmedFinding {
  finding: string
  reportHash: string
  reviewedAt: string
  version: string | null
  title: string
  summary: string
  origin: 'confirmed-finding'
}

interface ReviewedReport {
  origin: unknown
  findings: unknown[]
  reviews: unknown[]
  version: string | null
  reportHash: string
}

const maxJson = 2 * 1024 * 1024
const hashPattern = /^[a-f0-9]{64}$/
const findingPattern = /^F[1-9]\d{0,6}$/
const originDirectory = '.qa'
const json = async (
  directory: string,
  filename: string,
): Promise<{ value: unknown; raw: string }> => {
  const raw = await boundedText(await scopedPath(directory, filename), maxJson)
  return { value: JSON.parse(raw), raw }
}

function closedState(value: unknown): value is { reportHash: string; id?: unknown } {
  return (
    isRecord(value) &&
    Boolean(value.closed) &&
    typeof value.reportHash === 'string' &&
    hashPattern.test(value.reportHash)
  )
}

async function readReviewedReport(
  root: string,
  directory: string,
  state: unknown,
  version: string | null,
): Promise<ReviewedReport | null> {
  try {
    if (!closedState(state)) return null
    const origin = await scopedPath(root, originDirectory)
    if ((await realpath(directory)) !== (await realpath(origin))) return null
    const [{ value: report, raw }, { value: reviews }] = await Promise.all([
      json(origin, 'report.json'),
      json(origin, 'reviews.json'),
    ])
    if (
      !isRecord(report) ||
      digest(raw) !== state.reportHash ||
      report.id !== state.id ||
      report.version !== version ||
      !Array.isArray(report.findings) ||
      !Array.isArray(reviews) ||
      !reviews.every(
        (row): row is { finding: string } => isRecord(row) && typeof row.finding === 'string',
      )
    )
      return null
    return {
      origin: report,
      findings: report.findings,
      reviews: assessReviewContinuity(reviews, readReviewCheckpoint(origin)).accepted,
      version,
      reportHash: state.reportHash,
    }
  } catch {
    return null
  }
}

function validFindingId(id: unknown): id is string {
  return typeof id === 'string' && findingPattern.test(id)
}

function findingAt(
  host: RunContext['reviewEvidence'],
  context: ReviewedReport | null | undefined,
  id: unknown,
): ConfirmedFinding | null {
  if (!context || !validFindingId(id)) return null
  const { findings, reviews, reportHash, version } = context
  const decision = reviews.findLast(
    (item): item is Record<string, unknown> => isRecord(item) && item.finding === id,
  )
  const finding = findings.find(
    (item): item is Record<string, unknown> => isRecord(item) && item.id === id,
  )
  if (
    !finding ||
    decision?.reportHash !== reportHash ||
    decision.verdict !== 'confirmed' ||
    typeof decision.at !== 'string' ||
    !Number.isFinite(Date.parse(decision.at)) ||
    !text(decision.reproduction, 300) ||
    !text(decision.reviewer, 120)
  )
    return null
  if (!currentReview(host, context.origin, decision)) return null
  return {
    finding: id,
    reportHash,
    reviewedAt: decision.at,
    version,
    title: text(finding.title, 220),
    summary: text(finding.impact, 450),
    origin: 'confirmed-finding',
  }
}

async function readEntries(directory: string, names: string[], gaps: EvidenceGap[]) {
  const entries: Record<string, unknown>[] = []
  for (const name of names.slice(0, 80)) {
    try {
      const { value } = await json(directory, name)
      if (!isRecord(value) || value.id !== name.slice(0, -5))
        throw Error('Identificador de registro inválido')
      entries.push(value)
    } catch {
      gaps.push({ code: 'history-entry-unavailable' })
    }
  }
  return entries
}

async function libraryEntries(project: string | null, gaps: EvidenceGap[]) {
  if (!process.env.QA_MEMORY_DIR || !project) return []
  try {
    const library = await realpath(path.resolve(process.env.QA_MEMORY_DIR))
    const directory = await scopedPath(library, digest(project))
    if (!(await lstat(directory)).isDirectory()) return []
    const names = (await readdir(directory))
      .filter((name) => /^[a-f0-9]{64}\.json$/.test(name))
      .sort()
    if (names.length > 80) gaps.push({ code: 'history-entry-limit' })
    return await readEntries(directory, names, gaps)
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT'))
      gaps.push({ code: 'history-library-unavailable' })
    return []
  }
}

async function libraryOrigin(origin: string, project: string | null, version: string) {
  try {
    if (!path.isAbsolute(origin) || path.basename(origin) !== originDirectory) return null
    const root = await realpath(path.dirname(origin))
    const directory = await scopedPath(root, originDirectory)
    const { value: mission } = await json(root, 'mission.json')
    if (
      !isRecord(mission) ||
      mission.blind ||
      mission.project !== project ||
      mission.version !== version
    )
      return null
    const { value: state } = await json(directory, 'state.json')
    if (!isRecord(state) || digest(JSON.stringify(mission)) !== state.missionHash) return null
    return readReviewedReport(root, origin, state, version)
  } catch {
    return null
  }
}

function readRuleEntry(entry: Record<string, unknown>) {
  const rule = entry.rule
  const provenance = isRecord(rule) && isRecord(rule.provenance) ? rule.provenance : undefined
  if (
    !isRecord(rule) ||
    !provenance ||
    typeof provenance.reportHash !== 'string' ||
    !hashPattern.test(provenance.reportHash) ||
    typeof entry.origin !== 'string' ||
    typeof entry.id !== 'string' ||
    typeof rule.version !== 'string' ||
    !text(rule.version, 160) ||
    entry.id !== digest(JSON.stringify([provenance.reportHash, provenance.finding, rule.rule]))
  ) {
    return undefined
  }
  return { rule, id: entry.id, origin: entry.origin, version: rule.version, provenance }
}

type RuleEntry = NonNullable<ReturnType<typeof readRuleEntry>>

async function reviewedEvidence(
  host: RunContext['reviewEvidence'],
  { origin, version, provenance }: RuleEntry,
  project: string | null,
  reports: Map<string, ReviewedReport | null>,
) {
  const key = JSON.stringify([origin, version])
  if (!reports.has(key)) reports.set(key, await libraryOrigin(origin, project, version))
  const evidence = findingAt(host, reports.get(key), provenance.finding)
  if (
    !evidence ||
    evidence.reportHash !== provenance.reportHash ||
    evidence.reviewedAt !== provenance.reviewedAt
  ) {
    return null
  }
  const { reviewFingerprint } = provenance
  if (typeof reviewFingerprint !== 'string') return null
  return verifyEvidence(origin, { ...evidence, reviewFingerprint }, host) === 'current'
    ? evidence
    : null
}

function addCurrentRule(
  { rule, id }: RuleEntry,
  evidence: ConfirmedFinding,
  rules: RuleEvidence[],
  gaps: EvidenceGap[],
) {
  if (typeof rule.expires !== 'string' || !(Date.parse(rule.expires) > Date.now())) {
    gaps.push({ code: 'history-rule-expired' })
    return
  }
  const statement = text(rule.rule, 450)
  if (!statement) return
  rules.push({
    subject: text(rule.applies, 160),
    statement,
    value: '',
    scope: '',
    source: text(rule.source, 180),
    origin: 'confirmed-rule',
    revision: id,
    expires: rule.expires,
    reportHash: evidence.reportHash,
    reviewedAt: evidence.reviewedAt,
    finding: evidence.finding,
  })
}

async function collectLocalFindings(
  ctx: RunContext,
  version: string | null,
  history: Map<string, ConfirmedFinding>,
) {
  if (!ctx.state.closed) return
  const local = await readReviewedReport(ctx.root, ctx.dir, ctx.state, version)
  if (!local) return
  for (const finding of local.findings.slice(0, 80)) {
    const evidence = findingAt(
      ctx.reviewEvidence,
      local,
      isRecord(finding) ? finding.id : undefined,
    )
    if (evidence) history.set(evidence.reportHash + evidence.finding, evidence)
  }
}

/** Reconcile reusable rules and findings against their reviewed evidence. */
export async function confirmedHistory(
  ctx: RunContext,
  project: string | null,
  version: string | null,
  gaps: EvidenceGap[],
) {
  if (ctx.mission.blind) return { history: [], rules: [] }
  const history = new Map<string, ConfirmedFinding>()
  const rules: RuleEvidence[] = []
  await collectLocalFindings(ctx, version, history)
  const reports = new Map<string, ReviewedReport | null>()
  for (const entry of await libraryEntries(project, gaps)) {
    const current = readRuleEntry(entry)
    if (!current) {
      gaps.push({ code: 'history-entry-unavailable' })
      continue
    }
    const evidence = await reviewedEvidence(ctx.reviewEvidence, current, project, reports)
    if (!evidence) {
      gaps.push({ code: 'history-confirmation-unavailable' })
      continue
    }
    history.set(evidence.reportHash + evidence.finding, evidence)
    if (current.version === version) addCurrentRule(current, evidence, rules, gaps)
  }
  return { history: [...history.values()], rules }
}
