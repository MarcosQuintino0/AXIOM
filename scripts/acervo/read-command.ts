import { resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { readKnowledgeScope } from '../../src/context/knowledge/index.js'
import { readCollection } from '../../src/context/knowledge/onboarding.js'
import { requireThat } from '../../src/core/shared/assertions.js'
import { readAcervo } from './reader.js'

const usage =
  'Uso: read QA_ROOT scope.json catalog.json "PERGUNTA" [--limit 1..100] [--max-chars 1..100000]'

/** Return the exact measured string. Print it as is, because indentation would break the budget. */
export function readCommand([qaRoot, scopeFile, catalogFile, question, ...flags]: string[]) {
  requireThat(qaRoot && scopeFile && catalogFile && question && !question.startsWith('--'), usage)
  const { values } = parseArgs({
    args: flags,
    options: {
      limit: { type: 'string', default: '10' },
      'max-chars': { type: 'string', default: '6000' },
    },
  })
  const root = resolve(qaRoot)
  const view = readCollection(root, readKnowledgeScope(root, scopeFile), catalogFile)
  const payload = readAcervo(view, question, Number(values.limit), Number(values['max-chars']))
  return JSON.stringify(payload)
}
