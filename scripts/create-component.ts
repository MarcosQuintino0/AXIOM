import { componentFiles } from './generators/component.js'
import { writeComponent } from './generators/workspace.js'

try {
  const files = await componentFiles(process.argv.slice(2))
  writeComponent(process.cwd(), files)
  for (const file of Object.keys(files)) console.log('Created ' + file)
  console.log('Draft only. Complete the behavior, examples and tests before integration.')
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
