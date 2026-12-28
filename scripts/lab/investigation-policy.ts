import { isDeepStrictEqual } from 'node:util'

import type { KnowledgeView } from '../../src/context/knowledge/index.js'
import { requireThat } from '../../src/core/shared/assertions.js'
import { digest } from '../../src/core/shared/hash.js'
import { contentWords, normalize } from '../../src/modules/knowledge/language.js'
import { taskContext } from '../../src/modules/knowledge/task.js'
import type { MissionSummary } from '../../src/modules/product/journal.js'

const arms = ['P', 'S', 'I', 'K', 'F', 'L', 'Q', 'M', 'T', 'H', 'R', 'U'] as const
const withoutDocuments: readonly Arm[] = ['P', 'S', 'I']
const sampleSize = 2
/** Largest text and budget accepted by the knowledge search. */
const maxQuery = 2000
const maxChars = 100_000
/** Fixed date, so that repeated sessions of the study receive the same content. */
const recorded = '2026-01-01T00:00:00.000Z'

export type Arm = (typeof arms)[number]
type Step = Record<string, string | number | boolean>

export interface Doc {
  id: string
  title: string
  text: string
}

export interface Coverage {
  scenario: string
  version: 'v1' | 'v2'
  status: 'passed' | 'failed' | 'unknown'
}

export interface Checkpoint {
  steps: Step[]
  note: string
  hypothesis: string
  gap: string
  observed: object
}

export interface SequenceTest {
  steps: Step[]
  observed?: object
  invalid?: true
}

export interface PolicyInput {
  ticket: string
  docs: readonly Doc[]
  arm: Arm
  productSources?: readonly string[]
  coverage: readonly Coverage[]
  checkpoint: Checkpoint
}

export interface Policy {
  initial: Doc[]
  prior?: object
  coverage?: object
  gap: (query: string, seen?: readonly string[]) => Doc[]
  feedback: (tests: SequenceTest[]) => object
}

/** Present the documents to the real search as an authorized snapshot with one record for each. */
function snapshot(docs: readonly Doc[]): KnowledgeView {
  const version = '1'
  return {
    organization: 'laboratory',
    product: 'investigation-policy',
    version,
    asOf: recorded.slice(0, 10),
    revision: 1,
    items: docs.map(({ id, title, text }) => {
      const content = title + '\n\n' + text
      return {
        id,
        source: id,
        kind: 'document',
        origin: id,
        line: 1,
        version,
        text: content,
        stale: false,
        digest: digest(content),
      }
    }),
    conflicts: [],
    gaps: [],
  }
}

/** Return the best matches only. Fewer documents come back when the others do not match. */
function search(docs: readonly Doc[], query: string): Doc[] {
  const text = query.trim().slice(0, maxQuery)
  if (!text) return []
  const { hits } = taskContext(snapshot(docs), 'investigate', {
    text,
    mode: 'hybrid',
    limit: sampleSize,
    maxChars,
  })
  return hits.flatMap(({ id }) => docs.filter((doc) => doc.id === id))
}

function except(docs: readonly Doc[], delivered: readonly Doc[]) {
  const ids = new Set(delivered.map(({ id }) => id))
  return docs.filter(({ id }) => !ids.has(id))
}

/** Follow the words that the first documents add to the ticket. Titles come before the texts. */
function related(docs: readonly Doc[], ticket: string, found: readonly Doc[]) {
  const known = new Set(contentWords(normalize(ticket)))
  const content = [...found.map(({ title }) => title), ...found.map(({ text }) => text)].join(' ')
  const added = new Set(contentWords(normalize(content)).filter((word) => !known.has(word)))
  return search(except(docs, found), [...added].join(' '))
}

function initialDocs(
  docs: readonly Doc[],
  ticket: string,
  arm: Arm,
  productSources?: readonly string[],
): Doc[] {
  if (withoutDocuments.includes(arm)) return []
  if (arm === 'U') return [...docs]
  const found = productSources
    ? [...new Set(productSources)]
        .slice(0, sampleSize)
        .flatMap((id) => docs.filter((d) => d.id === id))
    : search(docs, ticket)
  return arm === 'L' ? [...found, ...related(docs, ticket, found)] : found
}

/** Contradictory records of the same version do not support either status. */
function statusOf(rows: readonly Coverage[], version: Coverage['version']) {
  const statuses = new Set(rows.filter((row) => row.version === version).map((row) => row.status))
  const [status] = statuses
  return statuses.size > 1 ? 'unknown' : status
}

/** A result of v1 is only a stale clue. It never fills the missing status of v2. */
function coverageMap(coverage: readonly Coverage[]) {
  const scenarios = Map.groupBy(coverage, ({ scenario }) => scenario)
  return {
    version: 'v2',
    exhaustive: false,
    scenarios: [...scenarios].map(([scenario, rows]) => {
      const previous = statusOf(rows, 'v1')
      return {
        scenario,
        status: statusOf(rows, 'v2') ?? 'unknown',
        ...(previous && { previous: { version: 'v1', status: previous, stale: true } }),
      }
    }),
  }
}

/** Same shape as the real journal, which keeps counts and identifiers but no mission content. */
function missionSummary(checkpoint: Checkpoint, coverage: readonly Coverage[]): MissionSummary {
  const seed = JSON.stringify([checkpoint, coverage])
  const opaque = (field: string) => digest(field + '\n' + seed)
  return {
    id: opaque('id'),
    session: opaque('session'),
    reportHash: opaque('report'),
    closed: recorded,
    recordedAt: recorded,
    counts: {
      findings: 0,
      coverage: coverage.length,
      runs: Number(checkpoint.steps.length > 0),
      hypotheses: Number(checkpoint.hypothesis.trim() !== ''),
    },
  }
}

function history({ arm, checkpoint, coverage }: PolicyInput): Pick<Policy, 'prior' | 'coverage'> {
  if (arm === 'M') return { coverage: coverageMap(coverage) }
  if (arm === 'H') return { prior: { observations: [missionSummary(checkpoint, coverage)] } }
  if (arm !== 'R') return {}
  const { steps, note, hypothesis, gap, observed } = checkpoint
  return { prior: structuredClone({ steps, note, hypothesis, gap, observed }) }
}

/** The only difference between two sequences: one field of a step or, without it, a whole step. */
interface Change {
  step: number
  field?: string
}

function singleChange(left: Step[], right: Step[]): Change | undefined {
  if (left.length !== right.length) {
    const [short, long] = left.length < right.length ? [left, right] : [right, left]
    const extra = long.findIndex((_, i) => isDeepStrictEqual(long.toSpliced(i, 1), short))
    return extra < 0 ? undefined : { step: extra + 1 }
  }
  const changes = left.flatMap((step, i) => {
    const other = right[i] ?? {}
    const fields = new Set([...Object.keys(step), ...Object.keys(other)])
    return [...fields]
      .filter((field) => step[field] !== other[field])
      .map((field) => ({ step: i + 1, field }))
  })
  return changes.length === 1 ? changes[0] : undefined
}

interface Comparison {
  /** Positions in the received list, counted from 1. */
  tests: [number, number]
  sameObservation: boolean
}

function compare(tests: readonly SequenceTest[]) {
  const valid = tests.flatMap(({ steps, observed, invalid }, i) =>
    invalid || observed === undefined ? [] : [{ number: i + 1, steps, observed }],
  )
  const contrasts: (Comparison & { change: Change })[] = []
  const repeats: Comparison[] = []
  for (const [i, left] of valid.entries()) {
    for (const right of valid.slice(i + 1)) {
      const comparison: Comparison = {
        tests: [left.number, right.number],
        sameObservation: isDeepStrictEqual(left.observed, right.observed),
      }
      const change = singleChange(left.steps, right.steps)
      if (change) contrasts.push({ ...comparison, change })
      else if (isDeepStrictEqual(left.steps, right.steps)) repeats.push(comparison)
    }
  }
  return { valid: valid.map(({ number }) => number), contrasts, repeats }
}

/**
 * Describe what the valid tests allow to compare and what is still missing. It knows no expected
 * result, so it never tells whether an observation is right or whether the investigation is over.
 */
function sufficiency(tests: readonly SequenceTest[]) {
  const { valid, contrasts, repeats } = compare(tests)
  const missing = {
    'no-valid-test': valid.length === 0,
    'no-single-change-contrast': contrasts.length === 0,
    'no-contrast-changed-the-observation':
      contrasts.length > 0 && contrasts.every((row) => row.sameObservation),
    'no-repeated-sequence': repeats.length === 0,
    'repeated-sequence-changed-the-observation': repeats.some((row) => !row.sameObservation),
  }
  const gaps = Object.entries(missing).flatMap(([code, present]) => (present ? [code] : []))
  return { valid, contrasts, repeats, gaps }
}

/**
 * Select what each arm of the study may see. Resources of another arm are absent or empty. The
 * `gap` lookup of arm Q never repeats a document that the session has already received.
 */
export function policy(input: PolicyInput): Policy {
  const { ticket, arm } = input
  requireThat(arms.includes(arm), 'Unknown study arm')
  // Copy only the declared fields, so that an annotation of the case never reaches the agent.
  const docs = input.docs.map(({ id, title, text }) => ({ id, title, text }))
  requireThat(new Set(docs.map(({ id }) => id)).size === docs.length, 'Expected distinct documents')
  const initial = initialDocs(docs, ticket, arm, input.productSources)
  const delivered = [...initial]
  return {
    initial,
    ...history(input),
    gap(query, seen = []) {
      if (arm !== 'Q') return []
      const found = search(
        except(docs, delivered).filter((doc) => !seen.includes(doc.id)),
        query,
      )
      delivered.push(...found)
      return found
    },
    feedback: (tests) => (arm === 'F' ? sufficiency(tests) : {}),
  }
}
