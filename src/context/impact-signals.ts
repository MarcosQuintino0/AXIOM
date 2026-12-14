import path from 'node:path'

import type { FileKind, SignalDefinition, SourceLine, SourceSignal } from './evidence-types.js'
import { imports } from './impact/imports.js'
import { safeLabel } from './safety.js'

export { importCandidates } from './impact/imports.js'

interface CommentState {
  block: boolean
}

interface ScannerState extends CommentState {
  sql: boolean
  openApi: { route: string; indent: number; propertyIndent?: number } | null
  pathsIndent: number | null
}

const identifier = '[A-Za-z_$][\\w$]*'
const declarationPatterns = [
  new RegExp(
    String.raw`^\s*(?:export\s+|default\s+|public\s+|private\s+|protected\s+|internal\s+|static\s+|async\s+|abstract\s+|sealed\s+|pub(?:\(crate\))?\s+)*(?:class|interface|def|fn|function|struct|enum|trait|type|record)\s+(${identifier})\b`,
  ),
  new RegExp(String.raw`^\s*func\s+(?:\([^)]*\)\s+)?(${identifier})\s*\(`),
  new RegExp(
    String.raw`^\s*(?:export\s+)?(?:const|let|var)\s+(${identifier})\s*(?::[^=]+)?=\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*=>|${identifier}\s*=>)`,
  ),
  new RegExp(
    String.raw`^\s*(?:(?:public|private|protected|internal|static|async|virtual|override|final)\s+)+(?:[\w<>,?\[\].]+\s+)?(${identifier})\s*\(`,
  ),
]
const method = 'GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|TRACE'
const methods = new Set(method.split('|'))
const routeReceivers = 'app|api|router|server|routes|r|blueprint'
const routePattern = new RegExp(
  String.raw`\b(?:${routeReceivers})\.(${method})\s*\(\s*(["'\x60])([^"'\x60]+)\2\s*(?=,|\))`,
  'gi',
)
const clientPattern = new RegExp(
  String.raw`\b(?:axios|http|httpClient|client|request)\.(${method})\s*\(\s*(["'\x60])([^"'\x60]+)\2`,
  'gi',
)
const annotations = new RegExp(
  String.raw`(?:@(\w+)Mapping|\[Http(\w+))\s*\(\s*(?:path\s*=\s*|value\s*=\s*)?["']([^"']+)["']`,
  'gi',
)
const documentEndpoint = new RegExp(String.raw`\b(${method})\s+(/[^\s\x60"']+)`, 'g')
const openApiMethod = new RegExp(String.raw`^\s*(${method})\s*:\s*`, 'i')
const continuedCall = new RegExp(
  String.raw`(?:\b(?:fetch|HandleFunc|\w+\.(?:route|${method}))|@\w+Mapping|\[Http\w+)\s*\(\s*$|\bfetch\s*\(\s*["'\x60][^"'\x60]+["'\x60]\s*,\s*\{?\s*$`,
  'i',
)
const sqlRelation =
  /\b(create\s+(?:or\s+replace\s+)?(?:table|view)|alter\s+table|drop\s+(?:table|view)|truncate(?:\s+table)?|insert\s+into|update|delete\s+from|from|join|references)\s+(?:(?:if\s+(?:not\s+)?exists|only)\s+)?((?:"[a-z_]\w*"|`[a-z_]\w*`|\[[a-z_]\w*\]|[a-z_]\w*)(?:\.(?:"[a-z_]\w*"|`[a-z_]\w*`|\[[a-z_]\w*\]|[a-z_]\w*))?)/gi
const sqlContext =
  /\b(?:select|with|update|delete\s+from|insert\s+into|create\s+(?:table|view)|alter\s+table|drop\s+(?:table|view)|truncate)\b/i
const unsupportedEndpointPath = /[^a-z\d/_:.{}%~!-]/i

function routePath(value: string) {
  let route = value
    .replace(/^\$\{[^{}]+\}(?=\/)/, '')
    .replace(/\$\{[^{}]+\}/g, '{}')
    .replace(/[?#].*$/, '')
    .replace(/<(?:\w+:)?\w+>/g, '{}')
    .replace(/(?:\{[^{}]+\}|:[A-Za-z_]\w*)/g, '{}')
    .replace(/\/+$/, '')
  if (value === '/') route = '/'
  if (!route.startsWith('/') || route.startsWith('//') || route.length > 160) return
  if (
    unsupportedEndpointPath.test(route) ||
    route.split('/').some((part) => part === '..' || part === '.')
  )
    return
  return route
}

function stripComment(line: string, state: CommentState, ext: string) {
  if (state.block) {
    const close = line.indexOf('*/')
    if (close < 0) return ''
    line = line.slice(close + 2)
    state.block = false
  }
  if (
    /^\s*(?:\/\/|\*|--(?:\s|$))/.test(line) ||
    (/^\.(?:py|rb|sh)$/.test(ext) && /^\s*#/.test(line))
  )
    return ''
  const block = /^\s*\/\*/.exec(line)
  if (block) {
    const close = line.indexOf('*/', block[0].length - 1)
    state.block = close < 0
    return close < 0 ? '' : line.slice(close + 2)
  }
  return line
}

type AddSignal = ReturnType<typeof signalWriter>['add']
type AddEndpoint = ReturnType<typeof signalWriter>['endpoint']
type RouteMatch = (
  verb: string | undefined,
  route: string | undefined,
  role: 'provider' | 'consumer',
) => void

interface SourceSpan {
  text: string
  anchors: SourceLine[]
}

// For multiline statements, preserve the source range and anchor on the first edited line.
function signalWriter(input: SourceLine, line: string, emit: (signal: SourceSignal) => void) {
  const add = (
    signal: SignalDefinition,
    value?: string,
    verb?: string,
    { text, anchors }: SourceSpan = { text: line, anchors: [input] },
  ) => {
    const location = anchors.find(({ edited }) => edited) ?? input
    const last = anchors.at(-1)
    if (value && value.length < 180)
      emit({
        ...signal,
        value,
        verb,
        line: location.line,
        ...(location.version === undefined ? {} : { version: location.version }),
        ...(location.edited === undefined ? {} : { edited: location.edited }),
        text: safeLabel(text.trim(), 130),
        ...(anchors.length > 1 && last ? { startLine: input.line, endLine: last.line } : {}),
      })
  }
  const endpoint = (
    verb: string | undefined,
    route: string | undefined,
    role: 'provider' | 'consumer' | 'document',
    span?: SourceSpan,
  ) => {
    if (!verb || !route) return
    const normalized = routePath(route)
    if (normalized && methods.has(verb.toUpperCase()))
      add({ type: 'endpoint', role }, `${verb.toUpperCase()} ${normalized}`, undefined, span)
  }

  return { add, endpoint }
}

function openApiPathAt(line: string, state: ScannerState, indent: number) {
  if (state.pathsIndent != null && indent <= state.pathsIndent) {
    state.pathsIndent = null
    state.openApi = null
  }
  if (/^\s*paths\s*:/.test(line)) state.pathsIndent = indent
  const openApiPath =
    state.pathsIndent == null ? null : /^\s*["']?(\/[a-z\d_./{}-]+)["']?\s*:\s*$/i.exec(line)
  if (openApiPath?.[1]) state.openApi = { route: openApiPath[1], indent }
  return openApiPath
}

function documentRoutes(line: string, state: ScannerState, endpoint: AddEndpoint) {
  const indent = line.search(/\S/)
  const openApiPath = openApiPathAt(line, state, indent)
  if (state.openApi && indent > state.openApi.indent) {
    state.openApi.propertyIndent ??= indent
    const verb = openApiMethod.exec(line)
    if (verb && indent === state.openApi.propertyIndent)
      endpoint(verb[1], state.openApi.route, 'document')
  } else if (!openApiPath) state.openApi = null
  for (const [, verb, route] of line.matchAll(documentEndpoint))
    endpoint(verb, route?.replace(/[),.;]+$/, ''), 'document')
}

function declarations(line: string, add: AddSignal) {
  for (const pattern of declarationPatterns) {
    const declaration = pattern.exec(line)
    if (declaration) {
      add({ type: 'symbol', role: 'declaration' }, declaration[1])
      break
    }
  }
}

function completesStatement(continuedImport: boolean, continuation: string) {
  if (continuedImport) return continuation.includes('}')
  return continuation.includes(')') || /^\w+\s*,\s*$/.test(continuation)
}

function statementAt(lines: SourceLine[], index: number, input: SourceLine, line: string) {
  const continuedImport = /^\s*(?:import(?:\s+type)?|export)\s*\{[^}]*$/.test(line)
  const anchors = [input]
  let statement = line
  if (continuedImport || continuedCall.test(line)) {
    for (const next of lines.slice(index + 1, index + 6)) {
      if (next.line !== (anchors.at(-1)?.line ?? input.line) + 1) break
      const continuation = next.text.trim()
      if (/^(?:\/\/|\/\*|--|#)/.test(continuation)) break
      anchors.push(next)
      statement += ' ' + continuation
      if (completesStatement(continuedImport, continuation)) break
    }
  }

  return { statement, anchors }
}

function flaskRoutes(statement: string, found: RouteMatch) {
  const flask = /\b(?:app|router|blueprint)\.route\(\s*["']([^"']+)["']([^)]*)\)/.exec(statement)
  if (flask?.[2] !== undefined) {
    const verbs = flask[2].match(/methods\s*=\s*\[([^\]]+)\]/)?.[1]
    if (verbs) {
      for (const verb of verbs.matchAll(/["'](\w+)["']/g)) found(verb[1], flask[1], 'provider')
    } else if (!flask[2].includes('methods')) found('GET', flask[1], 'provider')
  }
}

function fetchRoute(statement: string, found: RouteMatch) {
  const fetch = /\bfetch\(\s*(["'`])([^"'`]+)\1\s*(,\s*\{[^}]*|\))/.exec(statement)
  if (fetch?.[3]) {
    const options = fetch[3]
    const explicitMethod = /\bmethod\s*:\s*["'](\w+)["']/i.exec(options)?.[1]
    const emptyOptions =
      /^,\s*\{\s*$/.test(options) && /,\s*\{\s*\}\s*\)/.test(statement.slice(fetch.index))
    const verb = options === ')' || emptyOptions ? 'GET' : explicitMethod
    if (verb) found(verb, fetch[2], 'consumer')
  }
}

function requestRoutes(statement: string, found: RouteMatch) {
  for (const [, verb, , route] of statement.matchAll(routePattern)) found(verb, route, 'provider')
  for (const [, verb, , route] of statement.matchAll(clientPattern)) found(verb, route, 'consumer')
  for (const [, java, dotnet, route] of statement.matchAll(annotations))
    found(java || dotnet, route, 'provider')

  flaskRoutes(statement, found)
  const goRoute = /\b(?:http\.|\w+\.)?HandleFunc\(\s*["'](\w+)\s+(\/[^"']+)["']\s*,/.exec(statement)
  if (goRoute) found(goRoute[1], goRoute[2], 'provider')

  fetchRoute(statement, found)
}

function tableRole(verb: string) {
  if (/^(?:create|alter|drop|truncate)\b/.test(verb)) return 'schema'
  return /^(?:insert|update|delete)\b/.test(verb) ? 'write' : 'read'
}

function tableReferences(line: string, add: AddSignal) {
  for (const [, operation, name] of line.matchAll(sqlRelation)) {
    if (!operation || !name) continue
    const verb = operation.toLowerCase()

    const role = tableRole(verb)
    if (['select', 'set', 'where', 'if', 'table'].includes(name.toLowerCase())) continue
    add({ type: 'table', role }, name.replace(/["`[\]]/g, ''), verb)
  }
}

function sqlSignals(line: string, ext: string, state: ScannerState, add: AddSignal) {
  // SQL keywords need a statement context to avoid interpreting language imports as queries.
  state.sql ||=
    sqlContext.test(line) &&
    (ext === '.sql' ||
      /["'`]|\b(?:SELECT|UPDATE|DELETE|INSERT|CREATE|ALTER|DROP|TRUNCATE)\b/.test(line))

  if (ext === '.sql' || state.sql) tableReferences(line, add)
  if (line.includes(';')) state.sql = false
}

function freshScanner(): ScannerState {
  return { block: false, sql: false, openApi: null, pathsIndent: null }
}

function shouldScanRoutes(kind: FileKind, ext: string) {
  return kind === 'document' || /^\.(?:yaml|yml|json)$/.test(ext)
}

function statementSignals(
  { statement, anchors }: ReturnType<typeof statementAt>,
  ext: string,
  { add, endpoint }: ReturnType<typeof signalWriter>,
) {
  const span = { text: statement, anchors }
  for (const reference of imports(statement, ext)) {
    add({ type: 'import', role: 'import' }, reference, undefined, span)
  }
  requestRoutes(statement, (verb, route, role) => endpoint(verb, route, role, span))
}

/** Extract structural signals from redacted, line-numbered evidence. */
export function analyzeLines(
  lines: SourceLine[],
  source: string,
  kind: FileKind,
  emit: (signal: SourceSignal) => void,
) {
  const ext = path.posix.extname(source).toLowerCase()
  let state = freshScanner()
  let previous: number | undefined
  for (const [index, input] of lines.entries()) {
    if (previous !== undefined && input.line !== previous + 1) state = freshScanner()
    previous = input.line
    const line = kind === 'document' ? input.text : stripComment(input.text, state, ext)
    if (!line.trim()) continue

    const writer = signalWriter(input, line, emit)
    if (shouldScanRoutes(kind, ext)) documentRoutes(line, state, writer.endpoint)
    if (kind === 'document') continue
    declarations(line, writer.add)
    statementSignals(statementAt(lines, index, input, line), ext, writer)
    sqlSignals(line, ext, state, writer.add)
  }
}
