import { requireThat } from '../../core/shared/assertions.js'
import type { searchKnowledge } from './index.js'
import type { taskContext } from './task.js'

type Search = ReturnType<typeof searchKnowledge>
type ContextFields = Pick<
  Search,
  'organization' | 'product' | 'version' | 'revision' | 'asOf' | 'hits'
>

/** Nested to keep the shape version apart from the product version at the top level. */
const transport = { format: 'knowledge-compact', version: 1 } as const

/** Rebuild the exact bounded payload from the fields that remain in a compact response. */
export function boundedContext(result: ContextFields) {
  const { organization, product, version, revision, asOf, hits } = result
  if (!hits.length) return ''
  return JSON.stringify({ organization, product, version, revision, asOf, hits })
}

/**
 * Drop only the serialized `context`, which repeats the scope and hits of the same response.
 * `usedChars` still measures the omitted payload. Refuse any result that cannot be rebuilt exactly,
 * so a future field that exists only in the payload is never lost silently.
 */
export function compactContext(result: ReturnType<typeof taskContext> | Search) {
  const { context, ...rest } = result
  requireThat(
    boundedContext(rest) === context && rest.usedChars === context.length,
    'Compact transport cannot reproduce the knowledge context',
  )
  return { transport, ...rest }
}
