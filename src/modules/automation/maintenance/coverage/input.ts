import { requireThat as check } from '../../../../core/shared/assertions.js'
import { readMapJson } from '../../../product-map/files.js'
import { parseAccessMatrix, planAccess } from '../../access/index.js'
import { fields, list, oneOf, relativePath, text } from '../../input-fields.js'
import { strictJson } from '../../json.js'
import { candidatesCommand } from '../../risk/candidates/index.js'
import { COVERAGE_KINDS, type CoverageInput, type CoverageLink } from './model.js'

const MAX_LINKS = 20000

/** Parts of an access case that a requirement can prove. `decision` is the approved answer. */
const ACCESS_PROOFS = [
  'decision',
  'before',
  'after',
  'readback',
  'no-protected-content',
  'session-worked-before-end',
  'session-refused-after-end',
  'controlled-clock',
  'cookie-attributes',
] as const

function link(value: unknown, where: string): CoverageLink {
  const data = fields(value, where, ['kind', 'id', 'definition', 'requirement'], ['proves'])
  const kind = oneOf(data.kind, where + '.kind', COVERAGE_KINDS)
  const definition = text(data.definition, where + '.definition', 64)
  check(/^[a-f0-9]{64}$/u.test(definition), where + '.definition must be a lowercase SHA-256')
  check(
    (kind === 'access') === (data.proves !== undefined),
    where + '.proves is required for access and refused for field',
  )
  return {
    kind,
    id: text(data.id, where + '.id', 500),
    definition,
    requirement: text(data.requirement, where + '.requirement', 120),
    ...(data.proves !== undefined && {
      proves: oneOf(data.proves, where + '.proves', ACCESS_PROOFS),
    }),
  }
}

/** Validate the links file. The same requirement cannot be linked twice to one item. */
export function parseCoverage(value: unknown) {
  const data = fields(
    value,
    'coverage file',
    ['schema', 'links'],
    ['fields', 'access', 'discovery'],
  )
  check(data.schema === 1, 'coverage file schema must be 1')
  check(
    data.fields !== undefined || data.access !== undefined || data.discovery !== undefined,
    'coverage file requires fields or access',
  )
  const links = list(data.links, 'links', MAX_LINKS).map((item, index) =>
    link(item, 'links[' + index + ']'),
  )
  const keys = links.map(({ kind, id, requirement }) => JSON.stringify([kind, id, requirement]))
  check(new Set(keys).size === keys.length, 'links repeat a requirement for the same item')
  return {
    ...(data.discovery !== undefined && { discovery: relativePath(data.discovery, 'discovery') }),
    ...(data.fields !== undefined && { fields: relativePath(data.fields, 'fields') }),
    ...(data.access !== undefined && { access: relativePath(data.access, 'access') }),
    links,
  }
}

/** Read the links and recompute both plans, so that an edited report cannot grant coverage. */
export async function loadCoverage(root: string, path: string): Promise<CoverageInput> {
  const read = (file: string) => readMapJson(root, file, strictJson)
  const declared = parseCoverage(await read(path))
  const args = declared.fields ? [declared.fields] : []
  if (declared.discovery) args.push('--discovery', declared.discovery)
  return {
    fields: args.length ? await candidatesCommand(root, args) : null,
    access: declared.access ? planAccess(parseAccessMatrix(await read(declared.access))) : null,
    links: declared.links,
  }
}
