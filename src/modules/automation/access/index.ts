import { requireThat as check } from '../../../core/shared/assertions.js'
import { readMapJson } from '../../product-map/files.js'
import { strictJson } from '../json.js'
import { namedOptions } from '../options.js'
import { parseAccessMatrix } from './input.js'
import { planAccess } from './plan.js'

export { parseAccessMatrix } from './input.js'
export type * from './model.js'
export { planAccess } from './plan.js'

const USAGE = 'Expected automation access plan MATRIX.json [--previous MATRIX.json]'

async function readMatrix(root: string, path: string) {
  return parseAccessMatrix(await readMapJson(root, path, strictJson))
}

/** Run `access plan` over local matrix files under the QA root. */
export async function accessCommand(root: string, args: string[]) {
  const [action, file, ...rest] = args
  check(action === 'plan' && file, USAGE)
  const previous = namedOptions(rest, ['--previous'], USAGE).get('--previous')
  return planAccess(
    await readMatrix(root, file),
    previous === undefined ? undefined : await readMatrix(root, previous),
  )
}
