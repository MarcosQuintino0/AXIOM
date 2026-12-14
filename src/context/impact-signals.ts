import path from 'node:path'

import type { FileKind, SignalDefinition, SourceLine, SourceSignal } from './evidence-types.js'
import { safeLabel } from './safety.js'

interface CommentState {
  block: boolean
}

interface ScannerState extends CommentState {
  sql: boolean
  openApi: { route: string; indent: number; propertyIndent?: number } | null
  pathsIndent: number | null
}

const translatedExtensions: Readonly<Record<string, readonly string[]>> = {
  '.js': ['.ts', '.tsx', '.jsx'],
  '.mjs': ['.mts'],
  '.cjs': ['.cts'],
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

function imports(line: string, ext: string) {
  const result: string[] = []
  if (/^\.(?:[cm]?[jt]sx?|vue|svelte)$/.test(ext)) {
    const declarations =
      /^\s*(?:import(?:\s+type)?|export)\s+(?:[^"']+?\s+from\s*)?['"]([^'"]+)['"]/.exec(line)
    if (declarations?.[1]) result.push(declarations[1])
    for (const match of line.matchAll(/\b(?:require|import)\s*\(\s*['"]([^'"]+)['"]\s*\)/g))
      if (match[1]) result.push(match[1])
  }
  if (ext === '.py') {
    const from = /^\s*from\s+(\.*[A-Za-z_][\w.]*|\.+)\s+import\s+([^#]+)/.exec(line)
    const direct = /^\s*import\s+([^#]+)/.exec(line)
    if (from?.[1] && from[2]) {
      const named = from[2]
        .replace(/[()]/g, '')
        .split(',')
        .map((value) => value.trim().split(/\s+/)[0] ?? '')
      const prefix = from[1].endsWith('.') ? from[1] : `${from[1]}.`
      result.push(
        from[1],
        ...named.filter((value) => /^\w+$/.test(value)).map((value) => prefix + value),
      )
    }
    if (direct?.[1])
      result.push(...direct[1].split(',').map((value) => value.trim().split(/\s+/)[0] ?? ''))
  }
  if (ext === '.rb') {
    const require = /^\s*require_relative\s*\(?\s*['"]([^'"]+)['"]/.exec(line)
    if (require?.[1]) result.push(require[1].startsWith('.') ? require[1] : './' + require[1])
  }
  if (ext === '.rs') {
    const module = /^\s*(?:pub(?:\(crate\))?\s+)?mod\s+(\w+)\s*;/.exec(line)
    const uses = /^\s*use\s+((?:crate|self|super)(?:::\w+)+)/.exec(line)
    if (module) result.push(`self::${module[1]}`)
    if (uses?.[1]) result.push(uses[1])
  }
  return result
}

/** Resolve possible local files for a language-specific import reference. */
export function importCandidates(reference: string, source: string, repository: string) {
  const ext = path.posix.extname(source).toLowerCase()
  const dir = path.posix.dirname(source)
  const root = repository === '.' ? '' : repository
  if (ext === '.py') {
    if (!/^\.*[A-Za-z_]?[\w.]*$/.test(reference)) return []
    const leading = /^\.+/.exec(reference)?.[0].length ?? 0
    const module = reference.slice(leading).replaceAll('.', '/')
    const bases = leading
      ? [path.posix.join(dir, ...Array<string>(leading - 1).fill('..'), module)]
      : [path.posix.join(root, module), path.posix.join(root, 'src', module)]
    return bases.flatMap((base) => [`${base}.py`, path.posix.join(base, '__init__.py')])
  }
  if (ext === '.rs') {
    const [first, ...parts] = reference.split('::')
    const base =
      first === 'crate'
        ? path.posix.join(root, 'src')
        : first === 'super'
          ? path.posix.dirname(dir)
          : dir
    return [parts, parts.slice(0, -1)].flatMap((parts) => {
      const module = path.posix.join(base, ...parts)
      return [`${module}.rs`, path.posix.join(module, 'mod.rs')]
    })
  }
  if (!/^\.{1,2}\//.test(reference)) return []
  const base = path.posix.join(dir, reference)
  if (ext === '.rb') return [base, `${base}.rb`]
  const extensions = [
    '.js',
    '.mjs',
    '.cjs',
    '.ts',
    '.mts',
    '.cts',
    '.jsx',
    '.tsx',
    '.vue',
    '.svelte',
    '.json',
  ]
  if (path.posix.extname(base)) {
    const translated = translatedExtensions[path.posix.extname(base)] ?? []
    return [base, ...translated.map((ext) => base.replace(/\.[^.]+$/, ext))]
  }
  return [base, ...extensions.flatMap((ext) => [`${base}${ext}`, `${base}/index${ext}`])]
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

/** Extract structural signals from redacted, line-numbered evidence. */
export function analyzeLines(
  lines: SourceLine[],
  source: string,
  kind: FileKind,
  emit: (signal: SourceSignal) => void,
) {
  const ext = path.posix.extname(source).toLowerCase()
  const state: ScannerState = { block: false, sql: false, openApi: null, pathsIndent: null }
  let previous: number | undefined
  for (const [index, input] of lines.entries()) {
    if (previous !== undefined && input.line !== previous + 1) {
      state.block = false
      state.sql = false
      state.openApi = null
      state.pathsIndent = null
    }
    previous = input.line
    const line = kind === 'document' ? input.text : stripComment(input.text, state, ext)
    if (!line.trim()) continue
    const add = (
      signal: SignalDefinition,
      value?: string,
      verb?: string,
      text = line,
      anchors = [input],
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
      text?: string,
      anchors?: SourceLine[],
    ) => {
      if (!verb || !route) return
      const normalized = routePath(route)
      if (normalized && methods.has(verb.toUpperCase()))
        add(
          { type: 'endpoint', role },
          `${verb.toUpperCase()} ${normalized}`,
          undefined,
          text,
          anchors,
        )
    }
    if (kind === 'document' || /^\.(?:yaml|yml|json)$/.test(ext)) {
      const indent = line.search(/\S/)
      if (state.pathsIndent != null && indent <= state.pathsIndent) {
        state.pathsIndent = null
        state.openApi = null
      }
      if (/^\s*paths\s*:/.test(line)) state.pathsIndent = indent
      const openApiPath =
        state.pathsIndent == null ? null : /^\s*["']?(\/[a-z\d_./{}-]+)["']?\s*:\s*$/i.exec(line)
      if (openApiPath?.[1]) state.openApi = { route: openApiPath[1], indent }
      if (state.openApi && indent > state.openApi.indent) {
        state.openApi.propertyIndent ??= indent
        const verb = openApiMethod.exec(line)
        if (verb && indent === state.openApi.propertyIndent)
          endpoint(verb[1], state.openApi.route, 'document')
      } else if (!openApiPath) state.openApi = null
      for (const [, verb, route] of line.matchAll(documentEndpoint))
        endpoint(verb, route?.replace(/[),.;]+$/, ''), 'document')
      if (kind === 'document') continue
    }
    for (const pattern of declarationPatterns) {
      const declaration = pattern.exec(line)
      if (declaration) {
        add({ type: 'symbol', role: 'declaration' }, declaration[1])
        break
      }
    }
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
        if (
          continuedImport
            ? continuation.includes('}')
            : continuation.includes(')') || /^\w+\s*,\s*$/.test(continuation)
        )
          break
      }
    }
    for (const reference of imports(statement, ext))
      add({ type: 'import', role: 'import' }, reference, undefined, statement, anchors)
    const found = (
      verb: string | undefined,
      route: string | undefined,
      role: 'provider' | 'consumer',
    ) => endpoint(verb, route, role, statement, anchors)
    for (const [, verb, , route] of statement.matchAll(routePattern)) found(verb, route, 'provider')
    for (const [, verb, , route] of statement.matchAll(clientPattern))
      found(verb, route, 'consumer')
    for (const [, java, dotnet, route] of statement.matchAll(annotations))
      found(java || dotnet, route, 'provider')
    const flask = /\b(?:app|router|blueprint)\.route\(\s*["']([^"']+)["']([^)]*)\)/.exec(statement)
    if (flask?.[2] !== undefined) {
      const verbs = flask[2].match(/methods\s*=\s*\[([^\]]+)\]/)?.[1]
      if (verbs) {
        for (const verb of verbs.matchAll(/["'](\w+)["']/g)) found(verb[1], flask[1], 'provider')
      } else if (!flask[2].includes('methods')) found('GET', flask[1], 'provider')
    }
    const goRoute = /\b(?:http\.|\w+\.)?HandleFunc\(\s*["'](\w+)\s+(\/[^"']+)["']\s*,/.exec(
      statement,
    )
    if (goRoute) found(goRoute[1], goRoute[2], 'provider')
    const fetch = /\bfetch\(\s*(["'`])([^"'`]+)\1\s*(,\s*\{[^}]*|\))/.exec(statement)
    if (fetch?.[3]) {
      const options = fetch[3]
      const explicitMethod = /\bmethod\s*:\s*["'](\w+)["']/i.exec(options)?.[1]
      const emptyOptions =
        /^,\s*\{\s*$/.test(options) && /,\s*\{\s*\}\s*\)/.test(statement.slice(fetch.index))
      const verb = options === ')' || emptyOptions ? 'GET' : explicitMethod
      if (verb) found(verb, fetch[2], 'consumer')
    }
    // SQL keywords need a statement context to avoid interpreting language imports as queries.
    state.sql ||=
      sqlContext.test(line) &&
      (ext === '.sql' ||
        /["'`]|\b(?:SELECT|UPDATE|DELETE|INSERT|CREATE|ALTER|DROP|TRUNCATE)\b/.test(line))
    if (ext === '.sql' || state.sql) {
      for (const [, operation, name] of line.matchAll(sqlRelation)) {
        if (!operation || !name) continue
        const verb = operation.toLowerCase()
        const role = /^(?:create|alter|drop|truncate)\b/.test(verb)
          ? 'schema'
          : /^(?:insert|update|delete)\b/.test(verb)
            ? 'write'
            : 'read'
        if (['select', 'set', 'where', 'if', 'table'].includes(name.toLowerCase())) continue
        add({ type: 'table', role }, name.replace(/["`[\]]/g, ''), verb)
      }
    }
    if (line.includes(';')) state.sql = false
  }
}
