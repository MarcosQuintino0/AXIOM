import { parseArgs } from 'node:util'

import { requireThat } from '../src/core/shared/assertions.js'

/** Use identical flags for one-off requests and the opt-in mission observer. */
export function queryOptions(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      mode: { type: 'string', default: 'hybrid' },
      limit: { type: 'string', default: '5' },
      'max-chars': { type: 'string', default: '6000' },
      continuation: { type: 'boolean', default: false },
      definitions: { type: 'boolean', default: false },
      reviews: { type: 'boolean', default: false },
      terminology: { type: 'boolean', default: false },
    },
  })
  const { mode, continuation, definitions, reviews, terminology } = values
  requireThat(mode === 'hybrid' || mode === 'lexical', 'Unexpected search mode')
  const limit = Number(values.limit)
  const maxChars = Number(values['max-chars'])
  return {
    mode,
    limit,
    maxChars,
    continuation,
    // Requested pilots only, so an ordinary query keeps its previous shape.
    ...(definitions && { definitions }),
    ...(reviews && { reviews }),
    ...(terminology && { terminology }),
  } as const
}
