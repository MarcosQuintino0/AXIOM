/** Allowlisted reading of curl and Invoke-WebRequest arguments. Anything unknown is refused. */

import { protectedWriteProblems } from './poc-names.js'

export interface RequestReading {
  problems: string[]
  targets: string[]
  /** True when the request can change data on the target. */
  mutating: boolean
  /** Upper-case HTTP method, GET when none is given and POST when only a body is. */
  method: string
}

const SHORT_VALUE = new Set('HdXbcowmFAerDuTzCyYEt')
const DENIED_SHORT = new Set('xKOJ')
const DENIED_LONG = new Set(
  'resolve connect-to proxy preproxy proxy-user proxy-header socks4 socks4a socks5 socks5-hostname unix-socket abstract-unix-socket config doh-url alt-svc hsts trace trace-ascii remote-name remote-name-all remote-header-name output-dir create-dirs netrc-file ftp-create-dirs'.split(
    ' ',
  ),
)
const SHORT_FLAG = new Set('sSiIkgGfvNq46L')
const LONG_VALUE = new Set(
  'header data data-raw data-binary data-urlencode json request cookie cookie-jar output write-out max-time connect-timeout max-redirs form form-string user-agent referer range retry retry-delay dump-header user upload-file url cacert cert key oauth2-bearer aws-sigv4 limit-rate max-filesize expect100-timeout interface'.split(
    ' ',
  ),
)
const LONG_FLAG = new Set(
  'silent show-error include head fail get globoff compressed insecure no-keepalive http1.1 http2 http3 path-as-is location verbose no-buffer ipv4 ipv6 fail-with-body basic digest ntlm negotiate anyauth tr-encoding raw location-trusted no-progress-meter progress-bar junk-session-cookies'.split(
    ' ',
  ),
)
const SHORT_NAMES: Readonly<Record<string, string>> = {
  d: 'data',
  H: 'header',
  X: 'request',
  b: 'cookie',
  c: 'cookie-jar',
  o: 'output',
  w: 'write-out',
  m: 'max-time',
  F: 'form',
  A: 'user-agent',
  e: 'referer',
  r: 'range',
  D: 'dump-header',
  L: 'location',
}
const WRITES = new Set(['output', 'cookie-jar', 'dump-header'])
const READS = new Set(['data', 'data-raw', 'data-binary', 'data-urlencode', 'json', 'form'])
/** A relative path with no ~, drive, parent hops or variables, or /dev/null (not &1 or NUL). */
function isSafeWritePath(value: string): boolean {
  if (value === '/dev/null') return true
  if (/^(?:nul|con|prn|aux|com\d|lpt\d)(?:\..*)?$/i.test(value)) return false
  return /^[\w.][\w./-]*$/.test(value) && !value.split('/').includes('..')
}

function declared(name: string, files: ReadonlySet<string>): boolean {
  return files.has(name.replaceAll('\\', '/').replace(/^\.\//, ''))
}

function writeUse(option: string, value: string, files: ReadonlySet<string>): string[] {
  if (value === '-' && ['cookie', 'cookie-jar', 'dump-header'].includes(option)) return []
  if (WRITES.has(option))
    return isSafeWritePath(value)
      ? value === '/dev/null'
        ? []
        : protectedWriteProblems(value, files)
      : [`--${option} grava em ${value}; use /dev/null ou um nome simples na pasta atual`]
  if (option === 'cookie' && !value.includes('=') && !isSafeWritePath(value))
    return [`-b lê o arquivo ${value}; use name=valor ou um arquivo simples da pasta atual`]
  return []
}

function readName(option: string, value: string): string | undefined {
  if (option === 'form') return /=[@<]([^;]+)/.exec(value)?.[1]
  if (option === 'data-urlencode') return /^[^=@]*@(.+)$/.exec(value)?.[1]
  return /^@([^;]+)/.exec(value)?.[1]
}

function fileUse(option: string, value: string, files: ReadonlySet<string>): string[] {
  if (WRITES.has(option) || option === 'cookie') return writeUse(option, value, files)
  if ((option === 'write-out' || option === 'header') && value.startsWith('@')) {
    const named = value.slice(1)
    return declared(named, files)
      ? []
      : [`--${option} lê o arquivo ${named}; coloque-o em arquivos ou escreva o texto no comando`]
  }
  if (!READS.has(option)) return []
  const name = readName(option, value)
  if (!name || name === '-' || declared(name, files)) return []
  return [
    `--${option} lê o arquivo ${name}; coloque-o em arquivos ou envie texto no próprio comando`,
  ]
}

const NOT_ALLOWED = (option: string) =>
  `a opção ${option} do curl muda o destino ou grava fora da pasta (proxy, --resolve, --connect-to, --unix-socket, --config, -O, --output-dir); remova`

interface Walk {
  get: boolean
  explicit: boolean
  problems: string[]
  targets: string[]
  follows: boolean
  stops: boolean
  mutating: boolean
  method: string
}

/** Record what a value option implies: a body or a non-read method changes data. */
function noteValue(name: string, value: string, walk: Walk): void {
  if (READS.has(name)) walk.mutating = true
  if (name === 'request') walk.method = value.toUpperCase()
  if (name === 'request') walk.explicit = true
  if (name === 'request' && !/^(?:GET|HEAD)$/i.test(value)) walk.mutating = true
  if (name === 'write-out' && value.includes('%output{'))
    walk.problems.push('-w com %output{...} grava arquivos; remova')
}

const LONG_LETTER: Readonly<Record<string, string>> = { location: 'L', get: 'G' }

function longOption(
  args: readonly string[],
  index: number,
  walk: Walk,
  files: ReadonlySet<string>,
): number {
  const arg = args[index] ?? ''
  const [name = '', ...inline] = arg.slice(2).split('=')
  const hasInline = arg.includes('=')
  if (DENIED_LONG.has(name)) walk.problems.push(NOT_ALLOWED('--' + name))
  if (LONG_FLAG.has(name)) noteFlag(LONG_LETTER[name] ?? '', walk)
  if (!LONG_VALUE.has(name)) return 0
  const value = hasInline ? inline.join('=') : (args[index + 1] ?? '')
  if (name === 'url') walk.targets.push(value)
  if (name === 'max-redirs') walk.stops = value === '0'
  noteValue(name, value, walk)
  walk.problems.push(...fileUse(name, value, files))
  return hasInline ? 0 : 1
}

function noteFlag(char: string, walk: Walk): void {
  if (char === 'L') walk.follows = true
  if (char === 'G') walk.get = true
}

function shortOptions(
  args: readonly string[],
  index: number,
  walk: Walk,
  files: ReadonlySet<string>,
): number {
  const arg = args[index] ?? ''
  for (let at = 1; at < arg.length; at++) {
    const char = arg[at] ?? ''
    if (SHORT_FLAG.has(char)) noteFlag(char, walk)
    else if (SHORT_VALUE.has(char)) {
      const attached = arg.slice(at + 1)
      const value = attached || (args[index + 1] ?? '')
      noteValue(SHORT_NAMES[char] ?? '', value, walk)
      walk.problems.push(...fileUse(SHORT_NAMES[char] ?? '', value, files))
      return attached ? 0 : 1
    } else if (DENIED_SHORT.has(char)) {
      walk.problems.push(NOT_ALLOWED('-' + char))
      return 0
    }
  }
  return 0
}

/** Read curl arguments against the option allowlist; returns problems and request targets. */
export function curlArguments(args: readonly string[], files: ReadonlySet<string>): RequestReading {
  const walk: Walk = {
    get: false,
    explicit: false,
    problems: [],
    targets: [],
    follows: false,
    stops: false,
    mutating: false,
    method: '',
  }
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? ''
    if (arg.startsWith('--')) index += longOption(args, index, walk, files)
    else if (arg.startsWith('-') && arg.length > 1) index += shortOptions(args, index, walk, files)
    else walk.targets.push(arg)
  }
  if (walk.follows && !walk.stops)
    walk.problems.push(
      '-L segue redirecionamentos para fora do escopo; remova -L ou use --max-redirs 0',
    )
  if (walk.get && !walk.explicit) walk.mutating = false
  const method = walk.method || (walk.mutating ? 'POST' : 'GET')
  return { problems: walk.problems, targets: walk.targets, mutating: walk.mutating, method }
}
