import { isRecord } from '../../../contracts/record.js'

export interface ApiOperation {
  metodo: string
  caminho: string
}

const METHODS = new Set(['get', 'post', 'put', 'patch', 'delete'])

function fromJson(text: string): ApiOperation[] {
  const data: unknown = JSON.parse(text)
  const paths = isRecord(data) ? data.paths : undefined
  if (!isRecord(paths)) return []
  return Object.entries(paths).flatMap(([caminho, item]) =>
    Object.keys(isRecord(item) ? item : {})
      .filter((method) => METHODS.has(method))
      .map((method) => ({ metodo: method.toUpperCase(), caminho })),
  )
}

/** Only the `paths` block is read: path keys and their HTTP method keys, by indentation. */
function fromYaml(text: string): ApiOperation[] {
  const found: ApiOperation[] = []
  let inPaths = false
  let pathIndent = -1
  let caminho = ''
  for (const line of text.split(/\r?\n/)) {
    if (/^\S/.test(line)) inPaths = /^paths\s*:/.test(line)
    if (!inPaths) continue
    const match = /^(\s+)['"]?([^\s'"][^'":]*)['"]?\s*:/.exec(line)
    if (!match) continue
    const [, indent = '', key = ''] = match
    if (key.startsWith('/')) {
      pathIndent = indent.length
      caminho = key.trim()
    } else if (caminho && METHODS.has(key) && indent.length === pathIndent + 2)
      found.push({ metodo: key.toUpperCase(), caminho })
  }
  return found
}

/** Operations of an OpenAPI document in JSON or YAML. */
export function openApiOperations(text: string): ApiOperation[] {
  const clean = text.replace(/^\uFEFF/, '')
  return clean.trimStart().startsWith('{') ? fromJson(clean) : fromYaml(clean)
}
