import { ruleStatus } from '../../src/context/knowledge/tickets.js'
import { isRecord, requireThat } from '../../src/core/shared/assertions.js'
import { taskContext } from '../../src/modules/knowledge/task.js'
import { readAcervo } from '../acervo/reader.js'
import type { Exercise } from './cases.js'
import { collection } from './collection.js'
import { measure } from './measure.js'
import { fourSources, retrievalCases, rivalClaims } from './sentinel-cases.js'
import { inWorkspace, openCase, passesRetrieval } from './sentinel-checks.js'

/** One named check. The ID is public, so it never quotes a query or a source. */
export interface SentinelCheck {
  id: string
  run: () => boolean
}

const mooring: Exercise = {
  id: 'disputed',
  query: 'Taxa de ancoragem',
  observed: 'Veleiro isento.',
  lines: [
    'Taxa de ancoragem isenta veleiros.',
    'Conferência do cais aprova o texto publicado.',
    'Conferência da frota rejeita o texto publicado.',
  ],
  required: [1, 2, 3],
  expected: 'conflict',
  variant: 'direct',
}

const berth: Exercise = {
  id: 'summary',
  query: 'Taxa de atracação',
  observed: 'Barco de carga cobrado.',
  lines: [
    'Taxa de atracação isenta veleiros.',
    'Resumo: taxa de atracação isenta todos os barcos.',
    'Parecer mantém o texto publicado.',
    'Parecer rejeita o resumo por ampliar a isenção.',
  ],
  required: [1, 3, 4],
  expected: 'correct',
  variant: 'summary',
}

function reviewedContext(root: string, exercise: Exercise, limit: number) {
  const view = collection(root, exercise).read()
  const result = taskContext(view, 'investigate', { text: exercise.query, limit })
  return { result, state: ruleStatus(view, 'policy').state }
}

/** The caution must remain even when the limit leaves the refutation itself out. */
function keepsDirectRefutation() {
  return inWorkspace((root) => {
    const { result, state } = reviewedContext(root, mooring, 1)
    const [hit] = result.hits
    return (
      state === 'disputed' &&
      hit?.id === 'rule' &&
      hit.disputedBy === 1 &&
      result.nextAction === 'review-refutation'
    )
  })
}

/** Rejecting a summary disputes the summary only. The confirmed rule keeps its authority. */
function separatesSummaryFromRule() {
  return inWorkspace((root) => {
    const { result, state } = reviewedContext(root, berth, 5)
    const rule = result.hits.find(({ id }) => id === 'rule')
    const summary = result.hits.find(({ id }) => id === 'summary')
    return (
      state === 'confirmed' &&
      rule !== undefined &&
      rule.disputedBy === undefined &&
      summary?.disputedBy === 1
    )
  })
}

/** The compact reader must return every required line exactly as authored, without omissions. */
function readsCompactly() {
  return inWorkspace((root) => {
    const { view, texts } = openCase(root, fourSources)
    const { sources, proofs, incomplete } = readAcervo(view, fourSources.queries[0])
    const cited = new Map(
      proofs.map(([index, line, text]) => {
        const source: unknown = sources[index]
        const id = isRecord(source) && typeof source.id === 'string' ? source.id : ''
        return [`${id}:${line}`, text]
      }),
    )
    return (
      !incomplete &&
      cited.size === proofs.length &&
      fourSources.required.every((line) => cited.has(line)) &&
      [...cited].every(([line, text]) => texts.get(line) === text)
    )
  })
}

/** The compact format cannot express a conflict, so it must refuse instead of hiding one. */
function refusesCompactConflict() {
  return inWorkspace((root) => {
    const { view } = openCase(root, rivalClaims)
    try {
      readAcervo(view, rivalClaims.queries[0])
      return false
    } catch (error) {
      return error instanceof Error && error.message.includes('há conflitos')
    }
  })
}

const completeByDefault = ['02', '03', '08', '09', '11', '12']
const completeWithContinuation = [...completeByDefault, '01', '05', '06']

/** Improvements may complete more open cases. Losing a complete case or the abstention fails. */
function keepsOpenCases(continuation: boolean) {
  const { rows } = measure(continuation)
  const expected = continuation ? completeWithContinuation : completeByDefault
  const complete = new Set(rows.filter(({ complete5 }) => complete5).map(({ id }) => id))
  const abstained = rows.some(({ id, action }) => id === '10' && action === 'no-context')
  return rows.length >= 12 && abstained && expected.every((id) => complete.has(id))
}

const checks: SentinelCheck[] = [
  ...retrievalCases.map((entry) => ({ id: entry.id, run: () => passesRetrieval(entry) })),
  { id: 'direct-refutation-survives-the-limit', run: keepsDirectRefutation },
  { id: 'refuted-summary-keeps-the-rule', run: separatesSummaryFromRule },
  { id: 'compact-reader-is-faithful', run: readsCompactly },
  { id: 'compact-reader-refuses-conflicts', run: refusesCompactConflict },
  { id: 'open-cases-by-default', run: () => keepsOpenCases(false) },
  { id: 'open-cases-with-continuation', run: () => keepsOpenCases(true) },
]

/**
 * Run each check once. An exception fails its own row without stopping the others, and its message
 * is dropped because it could quote a source. `interrupted` separates it from an unmet expectation.
 */
export function summarizeSentinel(entries: readonly SentinelCheck[]) {
  const ids = new Set(entries.map(({ id }) => id))
  requireThat(ids.size > 0 && ids.size === entries.length, 'Expected distinct sentinel checks')
  const interrupted: string[] = []
  const rows = entries.map(({ id, run }) => {
    try {
      return { id, passed: run() }
    } catch {
      interrupted.push(id)
      return { id, passed: false }
    }
  })
  const passed = rows.filter((row) => row.passed).length
  return {
    protocol: 'knowledge-sentinel/1' as const,
    totals: { cases: rows.length, passed, failed: rows.length - passed },
    interrupted,
    rows,
  }
}

/**
 * Permanent, open regression battery for local knowledge retrieval. It needs no arguments, network
 * or external data, and removes its temporary workspaces. Callers must fail when `totals.failed` is
 * not zero. The cases are public, so a full pass shows only that these behaviors were preserved. It
 * does not estimate accuracy on real products or replace the sealed evaluation.
 */
export function runSentinel() {
  return summarizeSentinel(checks)
}
