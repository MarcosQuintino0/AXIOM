import { resolve } from 'node:path'
import { parseArgs } from 'node:util'

import {
  ingestKnowledge,
  knowledgeHistory,
  readKnowledge,
  readKnowledgeExport,
  readKnowledgeScope,
} from '../src/context/knowledge/index.js'
import {
  applyPreview,
  inventory,
  preview,
  readCollection,
} from '../src/context/knowledge/onboarding.js'
import { readLocal } from '../src/context/knowledge/paths.js'
import { rehearseKnowledge } from '../src/context/knowledge/rehearsal.js'
import { requireThat } from '../src/core/shared/assertions.js'
import { searchKnowledge } from '../src/modules/knowledge/index.js'
import { taskContext } from '../src/modules/knowledge/task.js'
import { scenarioPlan } from '../src/modules/scenarios/index.js'
import { continuityCommand } from './knowledge-continuity.js'

const usage =
  'Expected sync|view|history|map|query|inventory|preview|apply|context|scenarios|rehearse QA_ROOT SCOPE.json [arguments]'

function rehearse([directory, file, request, ...extra]: string[]) {
  try {
    requireThat(directory && file && request && !extra.length, usage)
    const root = resolve(directory)
    return rehearseKnowledge(root, readKnowledgeScope(root, file), readLocal(root, request))
  } catch {
    throw new Error('Knowledge rehearsal failed')
  }
}

function queryOptions(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      mode: { type: 'string', default: 'hybrid' },
      limit: { type: 'string', default: '5' },
      'max-chars': { type: 'string', default: '6000' },
    },
  })
  const mode = values.mode
  requireThat(mode === 'hybrid' || mode === 'lexical', 'Unexpected search mode')
  return { mode, limit: Number(values.limit), maxChars: Number(values['max-chars']) } as const
}

function catalogAction(root: string, scope: ReturnType<typeof readKnowledgeScope>, args: string[]) {
  const [action, argument, ...options] = args
  requireThat(argument, usage)
  if (action === 'context') {
    const [task, text, ...flags] = options
    requireThat(task && text, usage)
    const view = readCollection(root, scope, argument)
    return taskContext(view, task, { text, ...queryOptions(flags) })
  }
  if (action === 'apply') {
    const [token] = options
    requireThat(token && options.length === 1, usage)
    return applyPreview(root, scope, argument, token)
  }
  requireThat(!options.length, usage)
  return action === 'inventory' ? inventory(root, scope, argument) : preview(root, scope, argument)
}

async function run([action, directory, file, argument, ...options]: string[]) {
  requireThat(directory && file && action, usage)
  const root = resolve(directory)
  const scope = readKnowledgeScope(root, file)
  if (action === 'scenarios') {
    requireThat(argument && options.length <= 1, usage)
    const model = readLocal(root, argument)
    const view = options[0] ? readCollection(root, scope, options[0]) : undefined
    return {
      organization: scope.organization,
      product: scope.product,
      version: scope.version,
      asOf: scope.asOf,
      revision: view?.revision,
      ...scenarioPlan(model, view),
    }
  }
  if (['inventory', 'preview', 'apply', 'context'].includes(action)) {
    requireThat(argument, usage)
    return catalogAction(root, scope, [action, argument, ...options])
  }
  if (action === 'query') {
    requireThat(argument && !argument.startsWith('--'), usage)
    const query = { text: argument, ...queryOptions(options) }
    return searchKnowledge(readKnowledge(root, scope), query)
  }
  requireThat(!options.length, usage)
  if (action === 'sync') {
    requireThat(argument, usage)
    const batch = readKnowledgeExport(root, scope, argument)
    const { revision, items, conflicts, gaps } = ingestKnowledge(root, scope, batch)
    return { revision, records: items.length, conflicts, gaps }
  }
  requireThat(argument === undefined, usage)
  switch (action) {
    case 'view':
      return readKnowledge(root, scope)
    case 'history':
      return knowledgeHistory(root, scope)
    case 'map': {
      // Loaded on demand: the map compiles its browser script and needs the TypeScript compiler.
      const { renderKnowledgeMap } = await import('./knowledge-map/index.js')
      return renderKnowledgeMap(readKnowledge(root, scope))
    }
    default:
      throw new Error(usage)
  }
}

try {
  const args = process.argv.slice(2)
  const result =
    args[0] === 'continuity'
      ? continuityCommand(args.slice(1))
      : args[0] === 'rehearse'
        ? rehearse(args.slice(1))
        : await run(args)
  process.stdout.write(
    (typeof result === 'string' ? result : JSON.stringify(result, null, 2)) + '\n',
  )
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Unable to read product knowledge')
  process.exitCode = 1
}
