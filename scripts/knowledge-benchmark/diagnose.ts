import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { KnowledgeRecord, KnowledgeView } from '../../src/context/knowledge/index.js'
import { requireThat } from '../../src/core/shared/assertions.js'
import { followingException } from '../../src/modules/knowledge/continuation.js'
import { glossaryEntry } from '../../src/modules/knowledge/language.js'
import { forTask } from '../../src/modules/knowledge/priority.js'
import { rank } from '../../src/modules/knowledge/rank.js'
import { supportFor } from '../../src/modules/knowledge/support.js'
import { taskContext } from '../../src/modules/knowledge/task.js'
import { compactContext } from '../knowledge-transport.js'
import { type Challenge, challengeCollection } from './challenge.js'
import { bounds, receive } from './receipt.js'

type Hits = ReturnType<typeof taskContext>['hits']

/**
 * First cause that kept a required line out of the packet:
 * - `not-authorized`: the authorized view has no such record.
 * - `no-candidate`: neither the ranking nor a support rule offered it.
 * - `beyond-limit`: it was offered after the five places were taken.
 * - `budget`: it was offered while a place was free, but did not fit the characters left.
 * - `ambiguous`: it defines a used term that its source defines in different ways.
 * - `withheld`: it defines a used term, but its authority is in doubt.
 */
export type MissingReason =
  'not-authorized' | 'no-candidate' | 'beyond-limit' | 'budget' | 'ambiguous' | 'withheld'

const supports = { definitions: true, reviews: true } as const
const pilots = { ...supports, continuation: true, terminology: true } as const

/** Source that the synthetic fixture assigns to a line. A line number alone is not an identity. */
function sourceOf({ split, review }: Challenge, line: number) {
  if (review) return line === 3 || line === 4 ? 'reviews' : 'manual'
  return split !== undefined && line > split ? 'annex' : 'manual'
}

function locate(view: KnowledgeView, exercise: Challenge, line: number) {
  const source = sourceOf(exercise, line)
  return view.items.find(
    (item) =>
      item.source === source &&
      item.line === line &&
      item.text === exercise.lines[line - 1] &&
      !glossaryEntry(item),
  )
}

/** Replay the bounded selection: a skipped row met either a full list or a short budget. */
function skipped(order: string[], id: string, taken: Set<string>, start: number): MissingReason {
  const before = order.slice(0, order.indexOf(id)).filter((entry) => taken.has(entry))
  return start + before.length >= bounds.limit ? 'beyond-limit' : 'budget'
}

/** Explain omissions from the same stages that selected the hits. The result takes record IDs. */
export function explainMissing(view: KnowledgeView, text: string, hits: Hits) {
  const ranked = hits.filter((hit) => !hit.support)
  const direct = new Set(ranked.map(({ id }) => id))
  const attached = new Set(hits.filter((hit) => hit.support).map(({ id }) => id))
  const { candidates } = rank(view, text, 'hybrid', pilots.terminology)
  const order = forTask(candidates, 'investigate').map(({ item }) => item.id)
  const find = followingException(view.items, ranked)
  const following = new Set(ranked.map((hit) => find(hit)?.id))
  const { rows, gaps } = supportFor(view, ranked, supports)
  const offered = rows.map(({ item }) => item.id)
  return (id: string | undefined): MissingReason => {
    if (id === undefined) return 'not-authorized'
    if (order.includes(id)) return skipped(order, id, direct, 0)
    if (following.has(id)) return 'budget'
    if (offered.includes(id)) return skipped(offered, id, attached, ranked.length)
    return gaps.find(({ ids }) => ids.includes(id))?.reason ?? 'no-candidate'
  }
}

function verifyAlternatives({ lines, required }: Challenge, alternatives: number[][]) {
  requireThat(required.length || !alternatives.length, 'A missing outcome has no alternative')
  requireThat(
    alternatives.every(
      (set) =>
        set.length > 0 &&
        new Set(set).size === set.length &&
        set.every((line) => Number.isSafeInteger(line) && line >= 1 && line <= lines.length),
    ),
    'Invalid evidence alternative',
  )
}

/** Compare delivered identities with the key only after the packet has been validated. */
function grade(
  { required }: Challenge,
  alternatives: number[][],
  target: (line: number) => KnowledgeRecord | undefined,
  delivered: Set<string>,
) {
  if (!required.length) return { complete: null, hit: null, alternative: false, absent: [] }
  const covered = (line: number) => delivered.has(target(line)?.id ?? '')
  const absent = required.filter((line) => !covered(line))
  const alternative = absent.length > 0 && alternatives.some((set) => set.every(covered))
  const complete = !absent.length || alternative
  return {
    complete,
    hit: [required, ...alternatives].flat().some(covered),
    alternative,
    absent: complete ? [] : absent,
  }
}

function inspect(view: KnowledgeView, exercise: Challenge, alternatives: number[][]) {
  const text = exercise.query
  const result = taskContext(view, 'investigate', { text, ...bounds, ...pilots })
  const wire = JSON.stringify(compactContext(result))
  const { groups, chars } = receive(wire, result.context, view, text)
  const records = groups.flat()
  const target = (line: number) => locate(view, exercise, line)
  const delivered = new Set(records.map(({ id }) => id))
  const { absent, ...score } = grade(exercise, alternatives, target, delivered)
  const explain = explainMissing(view, text, result.hits)
  return {
    id: exercise.id,
    category: exercise.category,
    ...score,
    missing: absent.map((line) => ({ line, reason: explain(target(line)?.id) })),
    hits: groups.length,
    lines: records.length,
    continuations: records.length - groups.length,
    supports: result.hits.filter((hit) => hit.support).length,
    omitted: result.omitted,
    conflicts: result.conflicts.length,
    gaps: result.gaps.length,
    chars,
    bytes: Buffer.byteLength(wire),
  }
}

/**
 * Diagnose the V10 packet of one synthetic exercise in a temporary workspace. The search receives
 * only the query and the authorized view. The row has counts, reasons and missing line numbers,
 * never text. Each alternative is a set of lines that is sufficient evidence by itself. When none
 * is complete, `missing` still refers to the required lines.
 */
export function diagnose(exercise: Challenge, alternatives: number[][] = []) {
  verifyAlternatives(exercise, alternatives)
  const root = mkdtempSync(join(tmpdir(), 'qa-diagnose-'))
  try {
    return inspect(challengeCollection(root, exercise).read(), exercise, alternatives)
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  }
}
