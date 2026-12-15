/** Allowlisted reading of curl and Invoke-WebRequest arguments. Anything unknown is refused. */

export interface RequestReading {
  problems: string[]
  targets: string[]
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
  const name = option === 'form' ? /=[@<]([^;]+)/.exec(value)?.[1] : /^@([^;]+)/.exec(value)?.[1]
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
  if (name === 'max-redirs' && value === '0') walk.stops = true
  walk.problems.push(...fileUse(name, value, files))
  return hasInline ? 0 : 1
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
    if (SHORT_FLAG.has(char)) {
      if (char === 'L') walk.follows = true
    } else if (SHORT_VALUE.has(char)) {
      const attached = arg.slice(at + 1)
      const value = attached || (args[index + 1] ?? '')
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
  const walk: Walk = { problems: [], targets: [], follows: false, stops: false }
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
  return { problems: walk.problems, targets: walk.targets }
}

function powershellValue(arg: string, value: string, files: ReadonlySet<string>): string[] {
  if (/^-outfile$/i.test(arg) && !isSafeWritePath(value))
    return [`-OutFile grava em ${value}; use um nome simples na pasta atual`]
  if (/^-infile$/i.test(arg) && !declared(value, files))
    return [`-InFile lê ${value}; coloque o arquivo em arquivos`]
  return []
}

/** Read Invoke-WebRequest/RestMethod parameters against the allowlist. */
export function powershellArguments(
  args: readonly string[],
  files: ReadonlySet<string>,
): RequestReading {
  const problems: string[] = []
  const targets: string[] = []
  let stops = false
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? ''
    const value = args[index + 1] ?? ''
    if (!arg.startsWith('-')) targets.push(arg)
    else if (POWERSHELL_VALUE.test(arg)) {
      index++
      if (/^-uri$/i.test(arg)) targets.push(value)
      stops ||= /^-maximumredirection$/i.test(arg) && value === '0'
      problems.push(...powershellValue(arg, value, files))
    } else if (!POWERSHELL_FLAG.test(arg))
      problems.push(`o parâmetro ${arg} não é permitido em Invoke-WebRequest/RestMethod`)
  }
  if (!stops) problems.push('use -MaximumRedirection 0 para não seguir redirecionamentos')
  return { problems, targets }
}
