import { requireThat } from '../../src/core/shared/assertions.js'
import { applyPreparation, previewPreparation } from './preparation.js'
import { readCommand } from './read-command.js'

const usage =
  'Uso: preview QA_ROOT ORIGINAL_ROOT config.json, apply QA_ROOT ORIGINAL_ROOT config.json TOKEN ou read QA_ROOT scope.json catalog.json "PERGUNTA"'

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
  if (process.argv[2] === 'read') {
    process.stdout.write(readCommand(process.argv.slice(3)) + '\n')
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
