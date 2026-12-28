import { arrayOf, isRecord, requireThat } from '../../src/core/shared/assertions.js'
import { maxSequenceSteps } from './investigation-exercise.js'
import { maxSequences } from './investigation-workspace.js'

// `context` repeats the hits, including the file of each one.
const locationFields = new Set(['origin', 'context'])

interface ContextInput {
  ticket: string
  manual: string
  withKnowledge: boolean
  /** Decoded answer of the `product` command. */
  product: unknown
  /** Text answer of the `orient` command. */
  orientation: string
}

function withoutLocations(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutLocations)
  if (!isRecord(value)) return value
  return Object.fromEntries(
    Object.entries(value)
      .filter(([name]) => !locationFields.has(name))
      .map(([name, item]) => [name, withoutLocations(item)]),
  )
}

/** Read optional fields of a decoded answer. An absent or unexpected value has no fields. */
export function recordOf(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {}
}

function records(value: unknown) {
  return arrayOf(value, isRecord) ? value : []
}

function texts(rows: Record<string, unknown>[], name: string) {
  return rows.map((row) => row[name]).filter((value) => typeof value === 'string')
}

/** The last line of the orientation is the mission file, which holds the local address. */
function guidance(orientation: string) {
  const end = orientation.lastIndexOf('\n')
  requireThat(end > 0, 'Expected the mission orientation')
  return orientation.slice(0, end).trim()
}

function knowledgeOf(product: Record<string, unknown>, withKnowledge: boolean) {
  const { status, results } = recordOf(product.knowledge)
  const expected = withKnowledge ? 'consulted' : 'not-configured'
  requireThat(status === expected, 'Unexpected knowledge lookup in the product entry')
  return withKnowledge ? { knowledge: withoutLocations(records(results)) } : {}
}

/** Select what the investigating agent may see from the answers of the real product entry. */
export function agentContext(input: ContextInput): Record<string, unknown> {
  const { ticket, manual, withKnowledge, product, orientation } = input
  requireThat(
    isRecord(product) && product.status === 'prepared' && product.executionRequested === true,
    'The product entry did not prepare the investigation',
  )
  const { gaps } = recordOf(product.local)
  return {
    ticket,
    manual,
    skills: texts(records(product.workflow), 'skill'),
    guidance: guidance(orientation),
    gaps: [...new Set(texts(records(gaps), 'code'))],
    limits: { sequences: maxSequences, stepsPerSequence: maxSequenceSteps },
    ...knowledgeOf(product, withKnowledge),
  }
}

function comparable(path: string) {
  return path.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase()
}

/** Refuse to deliver a context that names a private location in any of its texts. */
export function assertNoLocations(context: unknown, locations: readonly string[]) {
  // JSON doubles each backslash, so a Windows path is compared after undoing the escape.
  const content = comparable(JSON.stringify(context).replaceAll('\\\\', '\\'))
  requireThat(
    locations.every((location) => !content.includes(comparable(location))),
    'The context contains a private location',
  )
}
