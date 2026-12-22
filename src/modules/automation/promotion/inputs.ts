import { hasErrorCode, requireThat as check } from '../../../core/shared/assertions.js'
import { digest } from '../../../core/shared/hash.js'
import { readMapJson, sourceRoots } from '../../product-map/files.js'
import { resolveProductCatalog } from '../../product-map/index.js'
import { catalogFields, fields } from '../../product-map/validation.js'
import { strictJson } from '../json.js'
import { parseScope } from '../review.js'

const usage =
  'Expected automation promotion CATALOG.json SCOPE.json [--plan PLAN.json] [--cleanup CLEANUP.json] [alias=directory ...]'

function parseArguments(args: string[]) {
  const [catalog, scope, ...rest] = args
  check(catalog && scope, usage)
  const options = new Map<string, string>()
  while (rest[0]?.startsWith('--')) {
    const [option = '', path] = rest.splice(0, 2)
    check((option === '--plan' || option === '--cleanup') && path && !options.has(option), usage)
    options.set(option, path)
  }
  return {
    catalog,
    scope,
    plan: options.get('--plan'),
    cleanup: options.get('--cleanup'),
    grants: rest,
  }
}

/** Return undefined for an absent optional evidence file; any other failure still throws. */
export async function readOptional<T>(read: () => Promise<T>) {
  try {
    return await read()
  } catch (error) {
    if (hasErrorCode(error, 'ENOENT')) return undefined
    throw error
  }
}

async function readPlan(root: string, path: string) {
  let hash = ''
  const data = await readOptional(() =>
    readMapJson(root, path, (text) => {
      hash = digest(text)
      return strictJson(text)
    }),
  )
  return data === undefined ? undefined : { hash, data }
}

/** Read the mandatory catalog and scope, plus the optional plan, under the QA root. */
export async function readInputs(root: string, args: string[]) {
  const paths = parseArguments(args)
  const manifest = await readMapJson(root, paths.scope, strictJson)
  const scope = parseScope(manifest)
  const raw = fields(await readMapJson(root, paths.catalog, strictJson), catalogFields)
  const resolved = await resolveProductCatalog(root, raw, sourceRoots(paths.grants))
  check(!resolved.duplicateCount, 'Repeated run identity')
  return {
    manifest,
    scope,
    resolved,
    plan: paths.plan ? await readPlan(root, paths.plan) : undefined,
    cleanupPath: paths.cleanup,
  }
}

/** Already validated inputs of one promotion assessment. */
export type Inputs = Awaited<ReturnType<typeof readInputs>>
