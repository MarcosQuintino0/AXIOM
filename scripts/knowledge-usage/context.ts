import { resolve } from 'node:path'

import { readKnowledgeScope } from '../../src/context/knowledge/index.js'
import { readCollection } from '../../src/context/knowledge/onboarding.js'
import { requireThat } from '../../src/core/shared/assertions.js'
import { taskContext } from '../../src/modules/knowledge/task.js'
import { queryOptions } from '../knowledge-options.js'

const usage = 'Expected QA_ROOT SCOPE.json CATALOG.json plan|investigate TEXT [options]'

/** The step that refused or failed. Blind missions are refused at the scope step. */
export type FailureStage = 'arguments' | 'scope' | 'collection' | 'query'

export type ContextOutcome =
  | { ok: true; result: ReturnType<typeof taskContext> }
  | { ok: false; stage: FailureStage; message: string }

/**
 * Run the same steps, in the same order, as `scripts/knowledge.ts context` with its arguments.
 * The grant is read before the catalog, so refused missions never open product data.
 */
export function runContext(args: string[]): ContextOutcome {
  const progress: { stage: FailureStage } = { stage: 'arguments' }
  try {
    const [directory, file, catalog, task, text, ...flags] = args
    requireThat(directory && file, usage)
    const root = resolve(directory)
    progress.stage = 'scope'
    const scope = readKnowledgeScope(root, file)
    progress.stage = 'arguments'
    requireThat(catalog && task && text, usage)
    progress.stage = 'collection'
    const view = readCollection(root, scope, catalog)
    progress.stage = 'arguments'
    const options = queryOptions(flags)
    progress.stage = 'query'
    return { ok: true, result: taskContext(view, task, { text, ...options }) }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to read product knowledge'
    return { ok: false, stage: progress.stage, message }
  }
}
