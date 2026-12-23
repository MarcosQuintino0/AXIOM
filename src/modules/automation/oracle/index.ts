import { requireThat as check } from '../../../core/shared/assertions.js'
import { namedOptions } from '../options.js'
import { checkRequest, sealRequest } from './assess.js'
import { loadSubject } from './load.js'

export { readExecutions } from './execution.js'
export { gateOracle } from './gate.js'

const USAGE = 'Expected automation oracle check|seal|digest REQUEST.json [--seal SEAL]'

async function digestRequest(root: string, requestPath: string) {
  const { manifest, digests } = await loadSubject(root, requestPath)
  return {
    schema: 1,
    assertions: manifest.assertions.map(({ id }) => ({ id, digest: digests.get(id) ?? null })),
  }
}

/** Route `automation oracle`. Every operation only reads. */
export async function oracleCommand(root: string, args: string[]): Promise<unknown> {
  const [operation, request, ...rest] = args
  check(request, USAGE)
  if (operation === 'check') {
    const options = namedOptions(rest, ['--seal'], USAGE)
    return checkRequest(root, request, options.get('--seal'))
  }
  check(rest.length === 0, USAGE)
  if (operation === 'seal') return sealRequest(root, request)
  check(operation === 'digest', USAGE)
  return digestRequest(root, request)
}
