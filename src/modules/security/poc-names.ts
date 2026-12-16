/** Names that reach a generated shell script are checked here, once, before anything is written. */

const FINDING_ID = /^[A-Za-z0-9_-]{1,40}$/
const FILE_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,59}$/
const CONFIG_FILE = /^[._]?(?:curlrc|netrc|wgetrc|npmrc|pythonrc)\b/i
const VARIABLE = /^[A-Z][A-Z0-9_]{0,30}$/
const RESERVED =
  /^(?:BASE|QA_\w*|FONTES(?:_\d+)?|MISSAO_DIR|PATH|HOME|IFS|ENV|BASH\w*|SHELL\w*|CDPATH|PS[1-4]|PROMPT_COMMAND|TMPDIR|SSLKEYLOGFILE|GLOBIGNORE|HOSTALIASES|LOCALDOMAIN|RES_OPTIONS|OPENSSL_\w*|WGETRC|PWD|OLDPWD|PROXY|(?:LD|DYLD|NODE|NPM|CURL|SSL|REQUESTS|GIT)_\w*|PYTHON\w*|\w*_PROXY)$/i
const SESSION_PATH = /(?:^|\/)(?:login|signin|sign-in|logon|token|auth|session|sessions)\/?$/i

/** Why a finding id cannot be used in a report and a proof script. */
export function idProblems(id: string): string[] {
  return FINDING_ID.test(id)
    ? []
    : [`o id "${id.slice(0, 20)}" deve ter só letras, números, _ e - (até 40)`]
}

const DATA_NAME = /^[\w.-]+\.[A-Za-z0-9]{1,8}$/
const EXECUTABLE_NAME =
  /\.(?:sh|bash|zsh|ps1|bat|cmd|exe|dll|so|dylib|com|vbs|hta|wsf|lnk|rb|pl|php|jar|msi)$/i
const CODE_NAME = /\.(?:sh|bash|zsh|mjs|cjs|js|jsx|ts|py|ps1|bat|cmd|rb|php|pl)$/i
const RESERVED_FILE =
  /^(?:provas\.sh|rajada-[\w-]+(?:\.\d+)?\.mjs|qa-calc\.mjs|qa-guard\.mjs|\.provas\.tmp|qa_\w*)$/i

/** Why a command may not write to a name: declared files, generated scripts, code or tool config. */
export function protectedWriteProblems(name: string, files: ReadonlySet<string>): string[] {
  const plain = name.replace(/^\.\//, '')
  const protectedName =
    files.has(plain) ||
    RESERVED_FILE.test(plain) ||
    CODE_NAME.test(plain) ||
    CONFIG_FILE.test(plain)
  return protectedName
    ? [
        `não grave em ${plain}: é arquivo declarado, script ou configuração; use um nome novo como saida.json`,
      ]
    : []
}

/** Why a declared file name is refused: no folders, no leading dot, no tool configuration. */
export function fileNameProblems(name: string): string[] {
  if (!FILE_NAME.test(name) || name.includes('..'))
    return [
      `o nome de arquivo "${name.slice(0, 30)}" deve ter só letras, números, _ . - e nenhuma pasta`,
    ]
  if (CONFIG_FILE.test(name)) return [`o arquivo ${name} configura uma ferramenta; use outro nome`]
  if (RESERVED_FILE.test(name)) return [`o nome ${name} é reservado ao roteiro gerado`]
  return DATA_NAME.test(name) && !EXECUTABLE_NAME.test(name)
    ? []
    : [
        `${name}: use um arquivo de dados com extensão (.json, .txt, .csv, .xml, .svg, .html...) ou um script .mjs/.js/.py; programas e scripts de shell não são aceitos`,
      ]
}

/** BASE and FONTES(_n) come from the mission and are written by the generated script itself. */
export function isBuiltinVariable(name: string): boolean {
  return /^(?:BASE|FONTES(?:_\d+)?)$/.test(name)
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
