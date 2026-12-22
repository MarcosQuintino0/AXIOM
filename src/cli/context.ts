import { join } from 'node:path'

import type { impact } from '../context/impact.js'
import { boundedText, redact, safeRelative, scopedPath } from '../context/safety.js'
import type { ZohoConfig } from '../context/zoho.js'
import { read, save } from '../core/persistence/json.js'
import { requireThat } from '../core/shared/assertions.js'
import type { RunContext } from '../core/types.js'

const maxFileBytes = 256 * 1024
const maxBatchBytes = 16 * 1024
const maxReadLines = 120
const maxReadCharacters = 12_000
export const maxAdditionalFiles = 5
const defaultContextCharacters = 7_000
const minContextCharacters = 500
const maxContextCharacters = 24_000
const maxImpactRisks = 16
const maxImpactChanges = 20
const maxImpactEvidence = 10
const maxImpactPaths = 6

type ImpactReport = Awaited<ReturnType<typeof impact>>

function declaredPath({ mission }: RunContext, argument: unknown) {
  const file = safeRelative(argument)
  requireThat(
    file &&
      [...(mission.documents ?? []), ...(mission.sources ?? [])].some(
        (path) =>
          path === file || (path.replaceAll('\\', '/') === file && safeRelative(path) === file),
      ),
    'Arquivo fora da missão',
  )
  return file
}

async function excerpt(root: string, file: string, start: number, complete: boolean) {
  const text = redact(await boundedText(await scopedPath(root, file), maxFileBytes))
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const firstIndex = start - 1
  const numbered = lines
    .slice(firstIndex, firstIndex + maxReadLines)
    .map((line, index) => start + index + ' ' + line)
    .join('\n')
  if (complete)
    requireThat(
      lines.length <= maxReadLines && numbered.length <= maxReadCharacters,
      'File too long',
    )
  return numbered.slice(0, maxReadCharacters)
}

/** Read a numbered, redacted excerpt from a file declared in the mission. */
export async function readSource(ctx: RunContext, argument?: string, detail?: string) {
  const file = declaredPath(ctx, argument)
  const start = Number(detail ?? 1)
  requireThat(Number.isSafeInteger(start) && start > 0, 'Linha inválida')
  const text = await excerpt(ctx.root, file, start, false)
  ctx.state.contextCalls++
  return text
}

/** Validate every path before opening any file and settle all reads before releasing the lock. */
export async function readDocuments(ctx: RunContext, first: unknown, additional: unknown) {
  requireThat(
    Array.isArray(additional) && additional.length >= 1 && additional.length <= maxAdditionalFiles,
    'Invalid batch size',
  )
  const paths: unknown[] = additional
  const files = [first, ...paths].map((path) => {
    const file = declaredPath(ctx, path)
    const lower = file.toLowerCase()
    requireThat(lower !== 'mission.json' && !lower.split('/').includes('.qa'), 'Reserved file')
    return file
  })
  const keys = process.platform === 'win32' ? files.map((file) => file.toLowerCase()) : files
  requireThat(new Set(keys).size === files.length, 'Duplicate file')
  const reads = await Promise.allSettled(files.map((file) => excerpt(ctx.root, file, 1, true)))
  const documents = reads.map((result, index) => {
    requireThat(result.status === 'fulfilled', 'Batch read failed')
    return { file: files[index]!, text: result.value }
  })
  ctx.state.contextCalls += documents.length
  return documents
}

async function batchInput(root: string, argument?: string): Promise<unknown> {
  const path = safeRelative(argument)
  requireThat(
    path && path.endsWith('.json') && !path.toLowerCase().split('/').includes('.qa'),
    'Expected a local batch JSON file',
  )
  try {
    const text = await boundedText(await scopedPath(root, path), maxBatchBytes)
    return JSON.parse(text)
  } catch {
    // A parser error might otherwise echo private text from the file.
    throw new Error('Cannot read batch JSON')
  }
}

/** Collect ranked context or look up literal terms without a ticket or cache. */
export async function collectContext(
  { mission, root, state, dir }: RunContext,
  query?: string,
  detail?: string | Record<string, unknown>,
) {
  state.contextCalls++
  if (query === '--batch') {
    const { sourceBatch } = await import('../context/source-batch.js')
    const input = typeof detail === 'object' ? detail : await batchInput(root, detail)
    return sourceBatch(root, mission, input)
  }
  const { buildContext } = await import('../context/index.js')
  const config = process.env.QA_ZOHO_CONFIG
  const zoho = config ? read<ZohoConfig>(config) : undefined
  const limit = Math.min(
    maxContextCharacters,
    Math.max(minContextCharacters, Number(detail) || defaultContextCharacters),
  )
  return buildContext({
    mission,
    root,
    query: query || mission.prompt,
    limit,
    cacheDir: join(dir, 'cache'),
    ...(zoho ? { zoho } : {}),
  })
}

function projectImpact({ changes, risks, gaps, provenance }: ImpactReport) {
  return {
    changes: changes.map(({ id, source, repository, status, layer }) => ({
      id,
      source,
      repository,
      status,
      layer,
    })),
    risks: risks.map(({ id, title, priority, reason, changes, confidence }) => ({
      id,
      title,
      priority,
      reason,
      changes,
      confidence,
    })),
    gaps,
    provenance: { repositories: provenance.repositories },
  }
}

function compactImpact(report: ImpactReport, analysis: ReturnType<typeof projectImpact>) {
  const { changes, risks, nodes, impactPaths } = report
  const labels = new Map(nodes.map((node) => [node.id, node.label]))
  return {
    ...analysis,
    risks: analysis.risks.slice(0, maxImpactRisks),
    changes: analysis.changes.slice(0, maxImpactChanges),
    risksTotal: risks.length,
    changesTotal: changes.length,
    evidence: risks.slice(0, maxImpactEvidence).map((risk) => ({
      id: risk.id,
      source: risk.evidence?.[0]?.source,
      line: risk.evidence?.[0]?.line,
    })),
    paths: impactPaths.slice(0, maxImpactPaths).map((path) => ({
      from: changes.find((change) => change.id === path.change)?.source,
      to: labels.get(path.target),
      confidence: path.confidence,
      depth: path.edges.length,
    })),
  }
}

/** Persist the impact report and update the analysis used by subsequent planning. */
export async function analyzeImpact(context: RunContext, query?: string) {
  const { mission, state, dir } = context
  requireThat(!state.closed, 'Relato fechado')
  const { impact } = await import('../context/impact.js')
  const result = await impact(context, query ?? mission.prompt)
  save(join(dir, 'impact.json'), result)
  const analysis = projectImpact(result)
  state.analysis = analysis
  state.contextCalls++
  return mission.output === 'compact' ? compactImpact(result, analysis) : result
}
