import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'

import { isRecord } from '../../contracts/record.js'
import { checkOutput, writeArtifact } from '../../core/persistence/artifacts.js'
import { now } from '../../core/shared/clock.js'
import { digest } from '../../core/shared/hash.js'
import type { RunContext } from '../../core/types.js'
import type { ResolvedProduct } from './types.js'

/** Outcome of an automatic, content-free mission observation. */
export interface JournalResult {
  status: 'recorded' | 'existing' | 'disabled'
}

/** Useful counts of a sealed mission; never findings, verdicts or client text. */
interface MissionCounts {
  findings: number
  coverage: number
  runs: number
  hypotheses: number
}

/** Stable reference to one closed mission of the same product slice. */
export interface MissionSummary {
  id: string
  session: string
  reportHash: string
  closed: string
  recordedAt: string
  counts: MissionCounts
}

interface JournalEntry extends MissionSummary {
  schema: 1
  scope: string
  missionHash: string
}

interface Sealed {
  reportHash: string
  closed: string
  counts: MissionCounts
}

const hashPattern = /^[a-f0-9]{64}$/
const sessionPattern = /^[\w-]{1,80}$/
const entryPattern = /^[a-f0-9]{64}-[0-9]{14,20}-[a-f0-9]{64}\.json$/
const instantPattern = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/
const maxReport = 8 * 1024 * 1024
const maxEntry = 16 * 1024
const maxScan = 1000
const recentLimit = 20
const disabled: JournalResult = { status: 'disabled' }

function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value && typeof value === 'object') {
    const pairs = Object.entries(value).sort(([a], [b]) => Number(a > b) - Number(a < b))
    return (
      '{' + pairs.map(([key, item]) => JSON.stringify(key) + ':' + canonical(item)).join(',') + '}'
    )
  }
  return JSON.stringify(value) ?? 'null'
}

/** Fingerprint of everything that separates organizations, versions, environments and grants. */
function scopeKey({ profile, scope }: ResolvedProduct): string {
  return digest(
    canonical({
      profile: profile.id,
      workspace: profile.workspace,
      delivery: profile.delivery,
      integrations: [...profile.integrations].sort(),
      organization: scope.organization,
      product: scope.product,
      version: scope.version,
      blind: scope.blind,
      sources: [...scope.sources].sort(),
    }),
  )
}

function entryId(scope: string, session: string, { reportHash, closed, counts }: Sealed): string {
  return digest(canonical([scope, session, reportHash, closed, counts]))
}

function inside(base: string, target: string): boolean {
  const path = relative(base, target)
  return path !== '' && !path.startsWith('..') && !isAbsolute(path)
}

function samePath(left: string, right: string): boolean {
  try {
    return realpathSync(left) === realpathSync(right)
  } catch {
    return false
  }
}

function regularFile(file: string, limit: number): Buffer | null {
  try {
    const stat = lstatSync(file, { throwIfNoEntry: false })
    if (!stat?.isFile() || stat.nlink !== 1 || stat.size > limit) return null
    return readFileSync(file)
  } catch {
    return null
  }
}

function deliveryMatches({ profile, scope }: ResolvedProduct, ctx: RunContext): boolean {
  const { delivery } = profile
  const mapped = ctx.mission.mapDelivery
  return (
    mapped !== undefined &&
    canonical(mapped) === canonical(delivery) &&
    scope.organization === delivery.organization &&
    scope.product === delivery.product &&
    scope.version === delivery.version
  )
}

function corresponds(product: ResolvedProduct, ctx: RunContext): boolean {
  return (
    product.profile.access === 'record' &&
    deliveryMatches(product, ctx) &&
    canonical(product.mission) === canonical(ctx.mission) &&
    samePath(product.root, ctx.root) &&
    samePath(ctx.dir, join(ctx.root, '.qa')) &&
    sessionPattern.test(ctx.state.id)
  )
}

function validReport(
  report: unknown,
  ctx: RunContext,
  version: string,
): report is {
  findings: unknown[]
  coverage?: unknown
} {
  return (
    isRecord(report) &&
    report.id === ctx.state.id &&
    report.closed === ctx.state.closed &&
    report.version === version &&
    Array.isArray(report.findings)
  )
}

/** Re-read the sealed report under the session folder and verify its recorded hash. */
function sealed(ctx: RunContext, version: string): Sealed | null {
  const { closed, reportHash, runs, hypotheses } = ctx.state
  if (!closed || !reportHash || !hashPattern.test(reportHash)) return null
  const bytes = regularFile(join(ctx.dir, 'report.json'), maxReport)
  if (!bytes || digest(bytes) !== reportHash) return null
  let report: unknown
  try {
    report = JSON.parse(bytes.toString('utf8'))
  } catch {
    return null
  }
  if (!validReport(report, ctx, version)) return null
  const coverage = Array.isArray(report.coverage) ? report.coverage.length : 0
  const counts = {
    findings: report.findings.length,
    coverage,
    runs: runs.length,
    hypotheses: hypotheses.length,
  }
  return { reportHash, closed, counts }
}

/** Resolve home/.qa/journal without following links; create it only when recording. */
function journalDir(home: string, create: boolean): string | null {
  try {
    if (!isAbsolute(home) || !lstatSync(home).isDirectory()) return null
    const qa = join(home, '.qa')
    const dir = join(qa, 'journal')
    if (create) {
      checkOutput(qa, true)
      checkOutput(dir, true)
      mkdirSync(dir, { recursive: true })
    }
    if (!lstatSync(qa).isDirectory() || !lstatSync(dir).isDirectory()) return null
    return inside(realpathSync(home), realpathSync(dir)) ? dir : null
  } catch {
    return null
  }
}

function count(value: unknown): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function validCounts(value: unknown): value is MissionCounts {
  return (
    isRecord(value) &&
    count(value.findings) &&
    count(value.coverage) &&
    count(value.runs) &&
    count(value.hypotheses)
  )
}

function instant(value: unknown): value is string {
  return typeof value === 'string' && instantPattern.test(value)
}

function validEntry(value: unknown, scope: string, id: string): value is JournalEntry {
  return (
    isRecord(value) &&
    value.schema === 1 &&
    value.scope === scope &&
    value.id === id &&
    typeof value.session === 'string' &&
    typeof value.reportHash === 'string' &&
    sessionPattern.test(value.session) &&
    hashPattern.test(value.reportHash) &&
    instant(value.closed) &&
    instant(value.recordedAt) &&
    validCounts(value.counts) &&
    id ===
      entryId(scope, value.session, {
        reportHash: value.reportHash,
        closed: value.closed,
        counts: value.counts,
      })
  )
}

function filename(scope: string, closed: string, id: string) {
  return scope + '-' + closed.replace(/[^0-9]/g, '') + '-' + id + '.json'
}
function readEntry(dir: string, name: string, scope: string): MissionSummary | null {
  const id = name.slice(-69, -5)
  const bytes = regularFile(join(dir, name), maxEntry)
  if (!bytes) return null
  try {
    const value: unknown = JSON.parse(bytes.toString('utf8'))
    if (!validEntry(value, scope, id) || filename(scope, value.closed, id) !== name) return null
    const { session, reportHash, closed, recordedAt, counts } = value
    return {
      id,
      session,
      reportHash,
      closed,
      recordedAt,
      counts: {
        findings: counts.findings,
        coverage: counts.coverage,
        runs: counts.runs,
        hypotheses: counts.hypotheses,
      },
    }
  } catch {
    return null
  }
}

/**
 * Record a content-free observation of a confirmed close in the profile's private home.
 * Only writes when the profile may record, the delivery and mission match the session,
 * and the sealed report still matches its hash. Never promotes rules nor reruns close.
 */
export function recordMission(product: ResolvedProduct, ctx: RunContext): JournalResult {
  if (!corresponds(product, ctx)) return disabled
  const seal = sealed(ctx, product.profile.delivery.version)
  if (!seal) return disabled
  const dir = journalDir(product.home, true)
  if (!dir) return disabled
  const scope = scopeKey(product)
  const id = entryId(scope, ctx.state.id, seal)
  const name = filename(scope, seal.closed, id)
  if (readEntry(dir, name, scope)) return { status: 'existing' }
  const entry: JournalEntry = {
    schema: 1,
    id,
    scope,
    session: ctx.state.id,
    missionHash: ctx.state.missionHash,
    reportHash: seal.reportHash,
    closed: seal.closed,
    recordedAt: now(),
    counts: seal.counts,
  }
  writeArtifact(join(dir, name), JSON.stringify(entry, null, 2) + '\n')
  return { status: 'recorded' }
}

/** List the most recent valid observations of exactly this product slice, newest first. */
export function recentMissions(product: ResolvedProduct): MissionSummary[] {
  const dir = journalDir(product.home, false)
  if (!dir) return []
  const scope = scopeKey(product)
  const summaries: MissionSummary[] = []
  let names: string[]
  try {
    names = readdirSync(dir)
      .filter((name) => name.startsWith(scope + '-') && entryPattern.test(name))
      .sort()
      .reverse()
  } catch {
    return []
  }
  for (const name of names.slice(0, maxScan)) {
    const summary = readEntry(dir, name, scope)
    if (summary) summaries.push(summary)
  }
  return summaries
    .sort((a, b) => b.closed.localeCompare(a.closed) || a.id.localeCompare(b.id))
    .slice(0, recentLimit)
}

/** Look up a sealed session in its own delivery even after it leaves the recent list. */
export function hasReceipt(product: ResolvedProduct, state: RunContext['state']): boolean | null {
  const { closed, reportHash } = state
  if (!closed || !reportHash) return false
  const dir = journalDir(product.home, false)
  if (!dir) return false
  const scope = scopeKey(product)
  const prefix = scope + '-' + closed.replace(/[^0-9]/g, '') + '-'
  try {
    return readdirSync(dir).some((name) => {
      if (!name.startsWith(prefix) || !entryPattern.test(name)) return false
      const entry = readEntry(dir, name, scope)
      return entry?.session === state.id && entry.reportHash === reportHash
    })
  } catch {
    return null
  }
}
