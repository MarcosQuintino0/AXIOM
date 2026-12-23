import { requireThat as check } from '../../../core/shared/assertions.js'
import { readMapJson } from '../../product-map/files.js'
import { fields, list, oneOf, relativePath, text } from '../input-fields.js'
import { strictJson } from '../json.js'
import { type Candidate, graded, type Metric, METRICS, type SizeFinding } from './size-rules.js'

export interface SizeException {
  file: string
  metric: Metric
  name?: string
  reason: string
  reviewer: string
}

function exceptionOf(value: unknown, index: number): SizeException {
  const where = 'exceptions[' + index + ']'
  const item = fields(value, where, ['file', 'metric', 'reason', 'reviewer'], ['name'])
  return {
    file: relativePath(item.file, where + '.file'),
    metric: oneOf(item.metric, where + '.metric', METRICS),
    ...(item.name !== undefined && { name: text(item.name, where + '.name', 240) }),
    reason: text(item.reason, where + '.reason', 500),
    reviewer: text(item.reviewer, where + '.reviewer', 120),
  }
}

/** Read the reviewed exceptions from a strict JSON file inside the project. */
export async function readExceptions(project: string, path: string | undefined) {
  if (path === undefined) return []
  const raw = await readMapJson(project, path, (content) =>
    strictJson(content.replace(/^\uFEFF/u, '')),
  )
  const data = fields(raw, 'exceptions file', ['schema', 'exceptions'])
  check(data.schema === 1, 'exceptions file schema must be 1')
  return list(data.exceptions, 'exceptions', 500).map(exceptionOf)
}

function matches(exception: SizeException, candidate: Candidate) {
  return (
    exception.file === candidate.file &&
    exception.metric === candidate.metric &&
    (exception.name === undefined || candidate.names.includes(exception.name))
  )
}

/** Grade each candidate and mark the justified ones, returning the exceptions that matched nothing. */
export function applyExceptions(candidates: Candidate[], exceptions: SizeException[]) {
  const used = new Set<SizeException>()
  const findings = candidates.flatMap((candidate): SizeFinding[] => {
    const found = graded(candidate)
    if (!found) return []
    const applicable = exceptions.filter((item) => matches(item, candidate))
    for (const item of applicable) used.add(item)
    const [first] = applicable
    if (!first) return [found]
    const { reason, reviewer } = first
    return [{ ...found, status: 'justified' as const, reason, reviewer }]
  })
  return { findings, unusedExceptions: exceptions.filter((item) => !used.has(item)) }
}
