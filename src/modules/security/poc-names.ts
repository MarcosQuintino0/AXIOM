/** Names that reach a generated shell script are checked here, once, before anything is written. */

const FINDING_ID = /^[A-Za-z0-9_-]{1,40}$/
const FILE_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,59}$/
const CONFIG_FILE = /^[._]?(?:curlrc|netrc|wgetrc|npmrc|pythonrc)\b/i
const VARIABLE = /^[A-Z][A-Z0-9_]{0,30}$/
const RESERVED =
  /^(?:PATH|HOME|IFS|ENV|BASH_ENV|SHELL|CDPATH|PS[1-4]|PROMPT_COMMAND|TMPDIR|SSLKEYLOGFILE|PWD|OLDPWD|PROXY|(?:LD|DYLD|NODE|NPM|CURL|SSL|REQUESTS|GIT)_\w*|PYTHON\w*|\w*_PROXY)$/i
const SESSION_PATH = /(?:^|\/)(?:login|signin|sign-in|logon|token|auth|session|sessions)\/?$/i

/** Why a finding id cannot be used in a report and a proof script. */
export function idProblems(id: string): string[] {
  return FINDING_ID.test(id)
    ? []
    : [`o id "${id.slice(0, 20)}" deve ter só letras, números, _ e - (até 40)`]
}

/** Why a declared file name is refused: no folders, no leading dot, no tool configuration. */
export function fileNameProblems(name: string): string[] {
  if (!FILE_NAME.test(name) || name.includes('..'))
    return [
      `o nome de arquivo "${name.slice(0, 30)}" deve ter só letras, números, _ . - e nenhuma pasta`,
    ]
  return CONFIG_FILE.test(name)
    ? [`o arquivo ${name} configura uma ferramenta; use outro nome`]
    : []
}

/** Why a shell variable may not be assigned. Strict names are upper case; loops only need not be reserved. */
export function variableNameProblems(name: string, strict = true): string[] {
  if (RESERVED.test(name))
    return [
      `a variável ${name} muda o comportamento das ferramentas (proxy, PATH, NODE_*, CURL_*...); use outro nome`,
    ]
  return !strict || VARIABLE.test(name)
    ? []
    : [`a variável ${name} deve ter só letras maiúsculas, números e _ (por exemplo TOKEN_A)`]
}

/** A POST to a login, token or session endpoint only creates a session: no restoration needed. */
export function isSessionLogin(targets: readonly string[], method: string): boolean {
  if (method !== 'POST') return false
  return (
    targets.length > 0 && targets.every((item) => SESSION_PATH.test(item.split(/[?#]/)[0] ?? ''))
  )
}
