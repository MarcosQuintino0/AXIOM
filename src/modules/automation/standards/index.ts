import { isRecord, requireThat as check } from '../../../core/shared/assertions.js'
import { selectProject } from './files.js'

const USAGE =
  'Expected standards check --project DIRECTORY [--profile playwright|cypress|api] [--spec-root RELATIVE_DIRECTORY]' +
  ' or standards size with the same options and [--exceptions RELATIVE.json]'

const OPTIONS = {
  check: ['--project', '--profile', '--spec-root'],
  size: ['--project', '--profile', '--spec-root', '--exceptions'],
}

function argumentsOf(args: string[]) {
  const [operation, ...options] = args
  check(operation === 'check' || operation === 'size', USAGE)
  const values = new Map<string, string>()
  for (let index = 0; index < options.length; index += 2) {
    const name = options[index]
    const value = options[index + 1]
    check(
      name &&
        OPTIONS[operation].includes(name) &&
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
  return {
    operation,
    exceptions: values.get('--exceptions'),
    project: { path, ...(profile && { profile }), ...(specRoot && { specRoot }) },
  }
}

async function loaded<T>(load: () => Promise<T>) {
  try {
    return await load()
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

type CheckReport = ReturnType<(typeof import('./check.js'))['checkStandards']>
type SizeReport = Awaited<ReturnType<(typeof import('./size.js'))['sizeStandards']>>

/**
 * Read the selected automation project. `check` reports objective findings and pending reviews;
 * `size` reports advisory size measures. An operation known only at run time is typed as `check`.
 */
export function standardsCommand<Operation extends string>(
  root: string,
  args: [operation?: Operation, ...options: string[]],
): Promise<Operation extends 'size' ? SizeReport : CheckReport>
export async function standardsCommand(
  root: string,
  args: string[],
): Promise<CheckReport | SizeReport> {
  const { operation, exceptions, project } = argumentsOf(args)
  const selection = selectProject(root, project)
  if (operation === 'size') {
    const { sizeStandards } = await loaded(() => import('./size.js'))
    return sizeStandards(selection, exceptions)
  }
  const { checkStandards } = await loaded(() => import('./check.js'))
  return checkStandards(selection)
}
