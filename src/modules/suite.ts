import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import { currentReview } from '../context/review-verification.js'
import { safeRelative, scopedPath } from '../context/safety.js'
import { words } from '../context/sources.js'
import type { ExperimentStepInput } from '../contracts/experiment-input.js'
import { checkOutput } from '../core/persistence/artifacts.js'
import { save } from '../core/persistence/json.js'
import { isRecord, requireThat as check } from '../core/shared/assertions.js'
import { now } from '../core/shared/clock.js'
import type { RunContext } from '../core/types.js'
import { validatedAutomation } from './lifecycle/automation.js'
import { confirmed, failureAt, fileHash, findingId } from './lifecycle/evidence.js'
import { guardCoverage } from './lifecycle/guards.js'
import { recheckedRetest } from './lifecycle/recheck.js'
import { latestReceipt, readBug, readReceipt } from './lifecycle/records.js'
import { loopbackUrl, runRegression } from './lifecycle-regression.js'
import { readReviewHistory, sealed } from './review.js'
import {
  accountSuite,
  runAccounted,
  scopeFindings,
  type SuiteAccounting,
  type SuiteEntry,
  type SuiteScope,
} from './suite-accounting.js'

interface Selection {
  id: string
  title: string
  test: string
  overlap: string[]
}

interface Candidate extends Selection {
  steps: readonly ExperimentStepInput[]
}

interface SuiteRecord {
  version: string
  started: string
  selection: Selection[]
  results: SuiteEntry[]
  accounting: SuiteAccounting
  finished?: string
  passed?: boolean
}

type Finding = ReturnType<typeof sealed>['findings'][number]

function selectedFindings(value: unknown): string[] | undefined {
  check(
    value === undefined ||
      (Array.isArray(value) &&
        value.length > 0 &&
        new Set(value).size === value.length &&
        value.every((id: unknown): id is string => typeof id === 'string' && findingId.test(id))),
    'Seleção inválida',
  )
  return value
}

function hasCurrentApproval(ctx: RunContext, finding: string): boolean {
  const review = readReviewHistory(join(ctx.dir, 'reviews.json')).findLast(
    (entry) => entry.finding === finding,
  )
  return (
    review?.verdict === 'confirmed' &&
    review.reportHash === ctx.state.reportHash &&
    currentReview(ctx.reviewEvidence, ctx.state.id, { ...review })
  )
}

function lacksStepDigests(receipt: Record<string, unknown>): boolean {
  const { verification, prepared } = receipt
  if (!isRecord(verification) || !Array.isArray(prepared)) return false
  const preparations: unknown[] = prepared
  const references = [verification, ...preparations]
  return references.every((item) => isRecord(item) && !('runPlanHash' in item))
}

function keepsGuards(data: ReturnType<typeof confirmed>, steps: readonly ExperimentStepInput[]) {
  const { plan, result } = data.main
  const failure = failureAt(plan, result)
  return failure && guardCoverage({ plan, result, central: failure.step }, steps).preserved
}

function currentBug(ctx: RunContext, finding: Finding) {
  if (!findingId.test(finding.id)) return undefined
  const folder = join(ctx.dir, 'bugs', finding.id)
  const bug = readBug(folder)
  if (!bug) return undefined
  if (!hasCurrentApproval(ctx, finding.id)) return undefined
  if (bug.status !== 'fixed') return undefined
  check(
    bug.reportHash === ctx.state.reportHash && bug.finding === finding.id,
    'Chamado fora da revisão atual',
  )
  const retest = latestReceipt(folder, bug, 'retest')
  if (retest?.status !== 'fixed' || lacksStepDigests(retest)) return undefined
  return { folder, bug }
}

async function approvedCandidate(ctx: RunContext, finding: Finding, changed: Set<string>) {
  const current = currentBug(ctx, finding)
  if (!current) return undefined
  const { folder, bug } = current
  const entry = bug.history.findLast((item) => item.action === 'automate')
  if (!entry) return undefined
  const { file, record } = readReceipt(folder, entry)
  if (record.status !== 'validated') return undefined
  const data = confirmed(ctx, finding.id)
  recheckedRetest(ctx, data, folder, bug)
  const approved = validatedAutomation(file, record, 'suite')
  if (!keepsGuards(data, approved.steps)) return undefined
  const test = safeRelative(approved.test)
  check(
    test && fileHash(await scopedPath(ctx.root, test)) === approved.testHash,
    'Teste gerado alterado',
  )
  const matched = words(finding.title + ' ' + finding.source + ' ' + approved.title).filter(
    (word) => changed.has(word),
  )
  return {
    id: finding.id,
    title: approved.title,
    test,
    overlap: [...new Set(matched)],
    steps: approved.steps,
  }
}

interface Selected {
  scope: SuiteScope
  candidates: Candidate[]
  accounting: SuiteAccounting
}

/**
 * Evaluate only requested sealed findings. Unrequested findings are inventoried by ID and their
 * bug, review and automation artifacts are never read.
 */
async function selectCandidates(ctx: RunContext, ids: string[] | undefined): Promise<Selected> {
  const changes = ctx.state.analysis?.changes ?? []
  const changed = new Set(words(changes.map((change) => change.source).join(' ')))
  const findings = sealed(ctx).findings
  const scope = scopeFindings(
    findings.map(({ id }) => id),
    ids,
  )
  const requested = new Set(scope.requested)
  const candidates: Candidate[] = []
  for (const finding of findings) {
    if (!requested.has(finding.id)) continue
    const candidate = await approvedCandidate(ctx, finding, changed)
    if (candidate) candidates.push(candidate)
  }
  candidates.sort((first, second) => second.overlap.length - first.overlap.length)
  const accounting = accountSuite(
    scope,
    candidates.map(({ id }) => id),
    [],
    'selected',
  )
  if (ids) {
    const missing = [...accounting.unknown, ...accounting.ineligible]
    check(missing.length === 0, 'Seleção inclui regressão indisponível: ' + missing.join(', '))
  }
  return { scope, candidates, accounting }
}

function regressionRunner(folder: string, url: URL) {
  return async (candidate: Candidate) => {
    const outDir = join(folder, candidate.id)
    mkdirSync(outDir)
    const result = await runRegression({ baseUrl: url.href, steps: candidate.steps, outDir })
    save(join(outDir, 'result.json'), result)
    return result
  }
}

/** Persist the record before start, after every result and at the stop, including exceptions. */
async function executeSuite(
  dir: string,
  { url, version }: { url: URL; version: string },
  { scope, candidates, accounting }: Selected,
  selection: Selection[],
) {
  const folder = join(dir, 'suites', randomUUID())
  checkOutput(join(dir, 'suites'), true)
  mkdirSync(folder, { recursive: true })
  const record: SuiteRecord = { version, started: now(), selection, results: [], accounting }
  const file = join(folder, 'suite.json')
  await runAccounted(scope, candidates, regressionRunner(folder, url), (snapshot) => {
    record.results = snapshot.results
    record.accounting = snapshot.accounting
    if (snapshot.passed !== undefined) {
      record.finished = now()
      record.passed = snapshot.passed
    }
    save(file, record)
  })
  return { ...record, file }
}

/** Select reviewed regressions by impact and optionally run them with an explicit synthetic fixture. */
export async function suite(ctx: RunContext, input: unknown = {}) {
  check(ctx.state.closed, 'Feche a investigação antes de selecionar regressões')
  check(isRecord(input), 'Seleção inválida')
  const ids = selectedFindings(input.findings)
  const selected = await selectCandidates(ctx, ids)
  const { candidates, accounting } = selected
  const selection = candidates.map(({ steps, ...candidate }) => candidate)
  if (!input.execute) return { selection, accounting }
  check(
    input.execute === true &&
      input.synthetic === true &&
      typeof input.version === 'string' &&
      input.version.trim() &&
      ids,
    'Confirme massa sintética, versão e lista de regressões',
  )
  return executeSuite(
    ctx.dir,
    { url: loopbackUrl(input.url), version: input.version },
    selected,
    selection,
  )
}
