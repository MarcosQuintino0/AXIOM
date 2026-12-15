/** Allowlisted reading of curl and Invoke-WebRequest arguments. Anything unknown is refused. */

export interface RequestReading {
  problems: string[]
  targets: string[]
  /** True when the request can change data on the target. */
  mutating: boolean
  /** Upper-case HTTP method, GET when none is given and POST when only a body is. */
  method: string
}

const SHORT_VALUE = new Set('HdXbcowmFAerD')
const SHORT_FLAG = new Set('sSiIkgGfvNq46L')
const LONG_VALUE = new Set(
  'header data data-raw data-binary data-urlencode json request cookie cookie-jar output write-out max-time connect-timeout max-redirs form user-agent referer range retry retry-delay dump-header'.split(
    ' ',
  ),
)
const LONG_FLAG = new Set(
  'silent show-error include head fail get globoff compressed insecure no-keepalive http1.1 http2 path-as-is location verbose no-buffer ipv4 ipv6 fail-with-body'.split(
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
const POWERSHELL_VALUE =
  /^-(?:uri|method|headers|body|contenttype|useragent|timeoutsec|maximumredirection|outfile|infile|websession|sessionvariable)$/i
const POWERSHELL_FLAG = /^-(?:usebasicparsing|skiphttperrorcheck|verbose|passthru)$/i

/** A relative path with no ~, drive, parent hops or variables, or a null device. */
export function isSafeWritePath(value: string): boolean {
  if (/^(?:\/dev\/null|NUL|\$null|&\d)$/i.test(value)) return true
  return /^[\w.-][\w./-]*$/.test(value) && !value.split('/').includes('..')
}

function declared(name: string, files: ReadonlySet<string>): boolean {
  return files.has(name.replaceAll('\\', '/').replace(/^\.\//, ''))
}

function writeUse(option: string, value: string): string[] {
  if (WRITES.has(option))
    return isSafeWritePath(value)
      ? []
      : [`--${option} grava em ${value}; use /dev/null ou um nome simples na pasta atual`]
  if (option === 'cookie' && !value.includes('=') && !isSafeWritePath(value))
    return [`-b lê o arquivo ${value}; use name=valor ou um arquivo simples da pasta atual`]
  return []
}

function fileUse(option: string, value: string, files: ReadonlySet<string>): string[] {
  if (WRITES.has(option) || option === 'cookie') return writeUse(option, value)
  if (!READS.has(option)) return []
  const name =
    option === 'form'
      ? /=[@<]([^;]+)/.exec(value)?.[1]
      : option === 'data-urlencode'
        ? /^[^=@]*@(.+)$/.exec(value)?.[1]
        : /^@([^;]+)/.exec(value)?.[1]
  if (!name || name === '-' || declared(name, files)) return []
  return [
    `--${option} lê o arquivo ${name}; coloque-o em arquivos ou envie texto no próprio comando`,
  ]
}

const NOT_ALLOWED = (option: string) =>
  `a opção ${option} do curl não é permitida; use só -s -S -i -I -X -H -d --json -F -b -c -o -w -m --max-redirs 0 (sem proxy, --resolve, --connect-to, --config, -u, -T, --url)`

interface Walk {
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
  if (name === 'request' && !/^(?:GET|HEAD)$/i.test(value)) walk.mutating = true
  if (name === 'write-out' && value.includes('%output{'))
    walk.problems.push('-w com %output{...} grava arquivos; remova')
}

function longOption(
  args: readonly string[],
  index: number,
  walk: Walk,
  files: ReadonlySet<string>,
): number {
  const arg = args[index] ?? ''
  const [name = '', ...inline] = arg.slice(2).split('=')
  const hasInline = arg.includes('=')
  if (LONG_FLAG.has(name)) {
    if (name === 'location') walk.follows = true
    return 0
  }
  if (!LONG_VALUE.has(name)) {
    walk.problems.push(NOT_ALLOWED('--' + name))
    return 0
  }
  const value = hasInline ? inline.join('=') : (args[index + 1] ?? '')
  if (name === 'max-redirs') walk.stops = value === '0'
  noteValue(name, value, walk)
  walk.problems.push(...fileUse(name, value, files))
  return hasInline ? 0 : 1
}

function noteFlag(char: string, walk: Walk): void {
  if (char === 'L') walk.follows = true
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
    } else {
      walk.problems.push(NOT_ALLOWED('-' + char))
      return 0
    }
  }
  return 0
}

/** Read curl arguments against the option allowlist; returns problems and request targets. */
export function curlArguments(args: readonly string[], files: ReadonlySet<string>): RequestReading {
  const walk: Walk = {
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
  const method = walk.method || (walk.mutating ? 'POST' : 'GET')
  return { problems: walk.problems, targets: walk.targets, mutating: walk.mutating, method }
}

function powershellValue(arg: string, value: string, files: ReadonlySet<string>): string[] {
  if (/^-outfile$/i.test(arg) && !isSafeWritePath(value))
    return [`-OutFile grava em ${value}; use um nome simples na pasta atual`]
  if (/^-infile$/i.test(arg) && !declared(value, files))
    return [`-InFile lê ${value}; coloque o arquivo em arquivos`]
  return []
}

/** A value that may be a spaced hash literal (@{ 'a' = "b" }); returns it and the extra words used. */
function psValue(args: readonly string[], index: number): [string, number] {
  const first = args[index + 1] ?? ''
  if (!/^@[{(]/.test(first)) return [first, 0]
  let extra = 0
  let text = first
  while (!/[})]$/.test(text) && index + 2 + extra < args.length) {
    text += ' ' + (args[index + 2 + extra] ?? '')
    extra++
  }
  return [text, extra]
}

function methodOf(arg: string, value: string): string {
  return /^-method$/i.test(arg) ? value.toUpperCase() : ''
}

function changesData(arg: string, value: string): boolean {
  if (/^-(?:body|infile)$/i.test(arg)) return true
  return /^-method$/i.test(arg) && !/^(?:get|head)$/i.test(value)
}

interface PsRead extends RequestReading {
  stops: boolean
}

/** Read one -Name value pair (value may be a spaced hash literal); returns the words used. */
function psParameter(
  args: readonly string[],
  index: number,
  files: ReadonlySet<string>,
  read: PsRead,
) {
  const arg = args[index] ?? ''
  const [value, extra] = psValue(args, index)
  if (/^-uri$/i.test(arg)) read.targets.push(value)
  read.stops ||= /^-maximumredirection$/i.test(arg) && value === '0'
  read.mutating ||= changesData(arg, value)
  read.method = methodOf(arg, value) || read.method
  read.problems.push(...powershellValue(arg, value, files))
  return 1 + extra
}

/** Read Invoke-WebRequest/RestMethod parameters against the allowlist. */
export function powershellArguments(
  args: readonly string[],
  files: ReadonlySet<string>,
): RequestReading {
  const read: PsRead = { problems: [], targets: [], mutating: false, method: '', stops: false }
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? ''
    if (!arg.startsWith('-')) read.targets.push(arg)
    else if (POWERSHELL_VALUE.test(arg)) index += psParameter(args, index, files, read)
    else if (!POWERSHELL_FLAG.test(arg))
      read.problems.push(`o parâmetro ${arg} não é permitido em Invoke-WebRequest/RestMethod`)
  }
  if (!read.stops) read.problems.push('use -MaximumRedirection 0 para não seguir redirecionamentos')
  return {
    problems: read.problems,
    targets: read.targets,
    mutating: read.mutating,
    method: read.method || (read.mutating ? 'POST' : 'GET'),
  }
}
