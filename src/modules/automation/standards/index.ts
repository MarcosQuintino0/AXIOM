import { isRecord, requireThat as check } from '../../../core/shared/assertions.js'
import { selectProject } from './files.js'

const USAGE =
  'Expected standards check --project DIRECTORY [--profile playwright|cypress|api] [--spec-root RELATIVE_DIRECTORY]'

function argumentsOf(args: string[]) {
  const [operation, ...options] = args
  check(operation === 'check', USAGE)
  const values = new Map<string, string>()
  for (let index = 0; index < options.length; index += 2) {
    const name = options[index]
    const value = options[index + 1]
    check(
      name &&
        ['--project', '--profile', '--spec-root'].includes(name) &&
        value &&
        value.trim() &&
        !value.startsWith('--') &&
        !values.has(name),
      USAGE,
    )
    values.set(name, value)
  }
  const path = values.get('--project')
  check(path, USAGE)
  const profile = values.get('--profile')
  const specRoot = values.get('--spec-root')
  return { path, ...(profile && { profile }), ...(specRoot && { specRoot }) }
}

async function checker() {
  try {
    const { checkStandards } = await import('./check.js')
    return checkStandards
  } catch (error) {
    if (
      isRecord(error) &&
      error.code === 'ERR_MODULE_NOT_FOUND' &&
      typeof error.message === 'string' &&
      error.message.startsWith("Cannot find package 'typescript'")
    ) {
      throw new Error(
        'Standards checking requires TypeScript in the QA Intelligence installation. Install its development dependencies with npm ci.',
        { cause: error },
      )
    }
    throw error
  }
}

/** Read the selected automation project and report objective findings and pending reviews. */
export async function standardsCommand(root: string, args: string[]) {
  const selection = selectProject(root, argumentsOf(args))
  const run = await checker()
  return run(selection)
}
