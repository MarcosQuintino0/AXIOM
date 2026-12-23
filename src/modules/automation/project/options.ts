import { requireThat as check } from '../../../core/shared/assertions.js'

function layoutOption(parameters: string[]) {
  check(
    !parameters.some((value) => value.startsWith('--layout=')),
    'Write the option as two arguments: --layout v3',
  )
  const index = parameters.indexOf('--layout')
  if (index < 0) return { rest: parameters, v3: false }
  check(parameters.lastIndexOf('--layout') === index, 'Use --layout only once')
  check(parameters[index + 1] === 'v3', 'Expected --layout v3, the only optional layout')
  const rest = parameters.filter((_, position) => position !== index && position !== index + 1)
  check(rest[0] === 'create' && rest[2] === 'api', 'Use --layout v3 to create API projects only')
  return { rest, v3: true }
}

/** With --layout, `--with-data` may also sit right after the product, before the delivery. */
function withDataLast(args: string[]) {
  if (args[5] !== '--with-data') return args
  return [...args.slice(0, 5), ...args.slice(6), '--with-data']
}

/** Separate the named options from the positional `project` arguments. */
export function projectOptions(parameters: string[]) {
  const { rest, v3 } = layoutOption(parameters)
  const ordered = v3 ? withDataLast(rest) : rest
  const withData = ordered.at(-1) === '--with-data'
  if (withData)
    check(ordered[0] === 'create' && ordered[2] === 'api', 'Use --with-data for API projects only')
  return { args: withData ? ordered.slice(0, -1) : ordered, withData, v3 }
}
