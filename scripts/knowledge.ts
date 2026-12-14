import { resolve } from 'node:path'
import { parseArgs } from 'node:util'

import {
  ingestKnowledge,
  knowledgeHistory,
  readKnowledge,
  readKnowledgeExport,
  readKnowledgeScope,
} from '../src/context/knowledge/index.js'
import { requireThat } from '../src/core/shared/assertions.js'
import { searchKnowledge } from '../src/modules/knowledge/index.js'
import { renderKnowledgeMap } from './knowledge-map/index.js'

const usage = 'Expected sync|view|history|map|query QA_ROOT SCOPE.json [EXPORT.json|TEXT]'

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

function run([action, directory, file, argument, ...options]: string[]) {
  requireThat(directory && file && action, usage)
  const root = resolve(directory)
  const scope = readKnowledgeScope(root, file)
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
    case 'map':
      return renderKnowledgeMap(readKnowledge(root, scope))
    default:
      throw new Error(usage)
  }
}

try {
  const result = run(process.argv.slice(2))
  process.stdout.write(
    (typeof result === 'string' ? result : JSON.stringify(result, null, 2)) + '\n',
  )
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Unable to read product knowledge')
  process.exitCode = 1
}
