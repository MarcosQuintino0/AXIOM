import { requireThat } from '../../src/core/shared/assertions.js'
import { applyPreparation, previewPreparation } from './preparation.js'
import { readCommand } from './read-command.js'
import { trailsCommand } from './trails-command.js'

const usage =
  'Uso: preview QA_ROOT ORIGINAL_ROOT config.json, apply QA_ROOT ORIGINAL_ROOT config.json TOKEN, read QA_ROOT scope.json catalog.json "PERGUNTA" ou trails QA_ROOT scope.json catalog.json "PERGUNTA"'

/** These commands already return their exact output line. */
const readers = new Map([
  ['read', readCommand],
  ['trails', trailsCommand],
])

async function run([action, qaRoot, originalRoot, config, token, ...extra]: string[]) {
  requireThat(qaRoot && originalRoot && config && !extra.length, usage)
  if (action === 'apply') {
    requireThat(token, usage)
    return applyPreparation(qaRoot, originalRoot, config, token)
  }
  requireThat(action === 'preview' && token === undefined, usage)
  return previewPreparation(qaRoot, originalRoot, config)
}

try {
  const reader = readers.get(process.argv[2] ?? '')
  if (reader) {
    process.stdout.write(reader(process.argv.slice(3)) + '\n')
  } else {
    const result = await run(process.argv.slice(2))
    process.stdout.write(JSON.stringify(result, null, 2) + '\n')
    if (!('imported' in result) && !result.token && (!result.provisional || result.blockers.length))
      process.exitCode = 1
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Não foi possível preparar o Acervo')
  process.exitCode = 1
}
