import { types } from 'node:util'

import { requireThat } from '../../src/core/shared/assertions.js'
import { exactRecord } from '../../src/modules/lifecycle/effect-input.js'

/** Version of the paired metrics format, shared by the input and the summary. */
export const protocol = 'knowledge-regression/1'

const maxRows = 10_000
const revisionPattern = /^[0-9a-f]{40}$/
const digestPattern = /^[0-9a-f]{64}$/
const inputKeys = ['protocol', 'baseline', 'candidate']
const runKeys = ['revision', 'corpus', 'policy', 'rows']
const rowKeys = ['id', 'passed']

/**
 * One measured run, with results indexed by the digest of the frozen case. The revision is
 * validated but left out, because it takes no part in the comparison.
 */
export interface Run {
  corpus: string
  policy: string
  results: Map<string, boolean>
}

function matches(value: unknown, pattern: RegExp): value is string {
  return typeof value === 'string' && pattern.test(value)
}

/** Refuse proxies first, because even listing their keys would run foreign code. */
function readFields(value: unknown, keys: string[], message: string) {
  requireThat(!types.isProxy(value) && exactRecord(value, keys), message)
  return value
}

/** Check the length before visiting items. A hole or a getter has no plain value to read. */
function readRows(value: unknown): unknown[] {
  const message = 'Invalid regression rows'
  requireThat(!types.isProxy(value) && Array.isArray(value), message)
  const length = value.length
  requireThat(length >= 1 && length <= maxRows, message)
  requireThat(Reflect.ownKeys(value).length === length + 1, message)
  return Array.from({ length }, (_, index): unknown => {
    const descriptor = Object.getOwnPropertyDescriptor(value, index)
    requireThat(descriptor && 'value' in descriptor, message)
    return descriptor.value
  })
}

function parseRow(value: unknown): [string, boolean] {
  const message = 'Invalid regression row'
  const { id, passed } = readFields(value, rowKeys, message)
  requireThat(matches(id, digestPattern) && typeof passed === 'boolean', message)
  return [id, passed]
}

function parseRun(value: unknown): Run {
  const message = 'Invalid regression run'
  const { revision, corpus, policy, rows } = readFields(value, runKeys, message)
  requireThat(matches(revision, revisionPattern), message)
  requireThat(matches(corpus, digestPattern) && matches(policy, digestPattern), message)
  const entries = readRows(rows).map(parseRow)
  const results = new Map(entries)
  requireThat(results.size === entries.length, 'Repeated regression case')
  return { corpus, policy, results }
}

/** Validate the exact schema of both runs. Messages are fixed and never quote the input. */
export function parseRegression(input: unknown): { baseline: Run; candidate: Run } {
  const message = 'Invalid regression input'
  const fields = readFields(input, inputKeys, message)
  requireThat(fields.protocol === protocol, message)
  return { baseline: parseRun(fields.baseline), candidate: parseRun(fields.candidate) }
}
