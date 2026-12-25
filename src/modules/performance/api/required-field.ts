import { matchesApi, type ProbeFile } from './requests.js'

/** `hidden`: an exclusion covers the field. `unsupported`: the path cannot be checked. */
export type FieldCheck = 'compared' | 'hidden' | 'unsupported'

/** Only fixed segments: a template or an encoded character could name another operation. */
const LITERAL_READ = /^GET ((?:\/[A-Za-z0-9._~-]+)+)$/

/** Object names separated by dots, with `[]` for any array position. */
const FIELD = /^(?:\[\]|[^\s.[\]#]+)(?:\[\]|\.[^\s.[\]#]+)*$/

function literalPath(api: string): string | undefined {
  const path = LITERAL_READ.exec(api)?.[1]
  return path?.split('/').some((part) => part === '.' || part === '..') ? undefined : path
}

/**
 * True when the file sends a GET to this very path. `matchesApi` also accepts a suffix, which
 * could be another operation, so it does not serve here. The query string is free.
 */
export function callsLiteralRead(file: ProbeFile, api: string): boolean {
  const path = literalPath(api)
  if (path === undefined) return false
  const measured = file.requisicoes.filter((request) => matchesApi(request, api))
  return measured.length > 0 && measured.every(({ caminho }) => caminho.split('?')[0] === path)
}

/** The root, every ancestor and the field, written as the response comparison writes them. */
function coveringPaths(field: string): string[] {
  const paths = ['']
  let current = ''
  for (const part of field.match(/\[\]|\.?[^.[\]]+/g) ?? []) {
    current += part
    paths.push(current)
  }
  return paths
}

/**
 * Tell whether `ignorar` takes a field, such as "items[].total", out of the comparison. It judges
 * only exclusions of the field and of what contains it: not whether a response has the field, nor
 * exclusions of something inside it. An entry with a literal index never excludes anything.
 */
export function checkRequiredField({ ignorar }: ProbeFile, field: string): FieldCheck {
  // A numeric name could be an array position, which has to be written as "[]".
  const numeric = field.split(/[.[\]]+/).some((name) => /^\d+$/.test(name))
  if (!FIELD.test(field) || numeric) return 'unsupported'
  const covering = new Set(coveringPaths(field))
  return ignorar.some((path) => covering.has(path)) ? 'hidden' : 'compared'
}
