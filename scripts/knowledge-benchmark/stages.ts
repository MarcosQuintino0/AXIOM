import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { KnowledgeView } from '../../src/context/knowledge/index.js'
import { requireThat } from '../../src/core/shared/assertions.js'
import { followingException } from '../../src/modules/knowledge/continuation.js'
import { glossaryEntry } from '../../src/modules/knowledge/language.js'
import { forTask } from '../../src/modules/knowledge/priority.js'
import { rank, type Ranked } from '../../src/modules/knowledge/rank.js'
import { supportFor } from '../../src/modules/knowledge/support.js'
import { taskContext } from '../../src/modules/knowledge/task.js'
import { compactContext } from '../knowledge-transport.js'
import { type Challenge, challengeCollection } from './challenge.js'
import { diagnose } from './diagnose.js'
import { bounds } from './receipt.js'
import { receiveSeries } from './sequence.js'

type Hits = ReturnType<typeof taskContext>['hits']

const supports = { definitions: true, reviews: true } as const
const pilots = { ...supports, continuation: true, terminology: true } as const

/**
 * Test sets of record IDs against the key. The verified fixture shows each distinct line once, so
 * its number and text identify the record. Without required lines there is nothing to complete.
 */
function coverage(view: KnowledgeView, { lines, required }: Challenge) {
  const targets = required.map(
    (line) =>
      view.items.find(
        (item) => item.line === line && item.text === lines[line - 1] && !glossaryEntry(item),
      )?.id,
  )
  return (ids: string[]) => {
    if (!targets.length) return null
    const present = new Set(ids)
    return targets.every((id) => id !== undefined && present.has(id))
  }
}

/** Rows without a proof or with a synonym match the query. Other proofs link to such a row. */
function countCandidates(rows: Ranked[]) {
  const direct = rows.filter(({ proof }) => !proof || proof.relation === 'equivalent').length
  return { direct, linked: rows.length - direct }
}

/** Count what the rules offered for the ranked hits, whether or not it fitted the packet. */
function countOffers(view: KnowledgeView, hits: Hits) {
  const ranked = hits.filter((hit) => !hit.support)
  const find = followingException(view.items, ranked)
  return {
    continuations: ranked.filter((hit) => find(hit) !== undefined).length,
    supports: supportFor(view, ranked, supports).rows.length,
  }
}

function inspect(view: KnowledgeView, exercise: Challenge) {
  const text = exercise.query
  const result = taskContext(view, 'investigate', { text, ...bounds, ...pilots })
  const wire = JSON.stringify(compactContext(result))
  const { positions, lines, chars, bytes } = receiveSeries(
    [{ wire, context: result.context, query: text }],
    view,
  )
  const { candidates } = rank(view, text, 'hybrid', pilots.terminology)
  const order = forTask(candidates, 'investigate').map(({ item }) => item.id)
  const delivered = result.hits.flatMap((hit) =>
    hit.continuation ? [hit.id, hit.continuation.id] : [hit.id],
  )
  const covers = coverage(view, exercise)
  return {
    candidates: countCandidates(candidates),
    offered: countOffers(view, result.hits),
    positions: { used: positions, remaining: bounds.limit - positions },
    evidenceLines: lines,
    chars: { used: chars, remaining: bounds.maxChars - chars },
    wireBytes: bytes,
    complete: {
      /** Direct and linked candidates, including terminology. Excludes continuations and supports. */
      rankedPoolWithoutSupports: covers(order),
      /** The first candidates in task order, as many as the positions, before the character budget. */
      leadingCandidates: covers(order.slice(0, bounds.limit)),
      /** Records of the validated compact packet, with its continuations and supports. */
      verifiedPacket: covers(delivered),
    },
  }
}

/** Both observers build their own workspace and packet, so a disagreement invalidates the row. */
function verifyAgreement(row: ReturnType<typeof inspect>, exercise: Challenge) {
  const other = diagnose(exercise)
  requireThat(
    row.positions.used === other.hits &&
      row.evidenceLines === other.lines &&
      row.chars.used === other.chars &&
      row.wireBytes === other.bytes &&
      row.complete.verifiedPacket === other.complete,
    'Stage accounting disagrees with the diagnosis',
  )
}

/**
 * Summarize how far the required evidence of one synthetic exercise got through the V10 stages.
 * The search receives only the query and the authorized view. The row has only counts and flags,
 * never IDs, labels or text. Every completeness flag is null when no evidence is required.
 */
export function summarizeStages(exercise: Challenge) {
  const { split, required } = exercise
  if (exercise.category === 'distributed')
    requireThat(
      split !== undefined &&
        required.some((line) => line <= split) &&
        required.some((line) => line > split),
      'Both sources need a required line',
    )
  const root = mkdtempSync(join(tmpdir(), 'qa-stages-'))
  try {
    const row = inspect(challengeCollection(root, exercise).read(), exercise)
    verifyAgreement(row, exercise)
    return row
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  }
}
