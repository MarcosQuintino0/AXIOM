/**
 * Helper scripts declared in arquivos do local computation only: no network, no processes, no
 * writes. This is a heuristic guard against mistakes, not a sandbox against a hostile operator.
 */

const SAFE_MODULES = new Set(
  (
    'crypto path util buffer fs fs/promises process os url timers/promises string_decoder ' +
    'hashlib hmac base64 json re time datetime math struct binascii itertools string secrets sys ' +
    'argparse os.path urllib.parse pathlib collections functools typing decimal uuid'
  )
    .split(' ')
    .flatMap((name) => [name, 'node:' + name]),
)
const NETWORK =
  /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|asyncio)\b|\bnew\s+URL\b|\bURL\s*\(/
const ADDRESS = /\bhttps?:\/\/|\bwss?:\/\//
const PROCESS =
  /child_process|subprocess|os\.system|os\.popen|\beval\s*\(|\b(?:execSync|execFileSync|execFile|spawnSync|spawn)\b|os\.exec\w*|\bFunction\s*\(|__import__|worker_threads|\bimport\s*\(/
const FILE_WRITE = new RegExp(
  [
    String.raw`\b(?:writeFile\w*|appendFile\w*|writeSync|createWriteStream|truncate\w*|unlink\w*|rm|rmSync|rmdir\w*|rename\w*|mkdir\w*|copyFile\w*|cp|cpSync|chmod\w*|symlink\w*)\s*\(`,
    String.raw`\bos\.(?:remove|unlink|rename|rmdir|removedirs|makedirs|mkdir|chmod|truncate)\b`,
    String.raw`\.(?:write_text|write_bytes|unlink|rmdir|mkdir)\s*\(`,
    String.raw`\bopen(?:Sync)?\s*\([^()]*?,\s*(?:mode\s*=\s*)?['"][rbt]*[wax+][rbt+]*['"]`,
  ].join('|'),
)
const OUTSIDE_READ =
  /\b(?:readFileSync|readFile|readdirSync|createReadStream|open)\s*\(\s*['"](?:\/|[A-Za-z]:[\\/]|\.\.)/
const ENDLESS = /\bwhile\s*\(\s*(?:true|1)\s*\)|\bfor\s*\(\s*;\s*;\s*\)|^\s*while\s+(?:True|1)\s*:/m
const STRING = /'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g

/** Drop block comments and whole-line comments, which are prose, not code. */
function withoutComments(content: string): string {
  return content.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*(?:\/\/|#).*$/gm, '')
}

function moduleNames(content: string): string[] {
  const names: string[] = []
  const patterns = [
    /\bfrom\s+['"]([^'"]+)['"]/g,
    /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g,
    /^\s*import\s+['"]([^'"]+)['"]/gm,
    /^\s*from\s+([\w.]+)\s+import\b/gm,
  ]
  for (const pattern of patterns)
    for (const match of content.matchAll(pattern)) names.push(match[1] ?? '')
  for (const match of content.matchAll(/^\s*import\s+([^'"\n]+)$/gm))
    for (const part of (match[1] ?? '').split(','))
      names.push(part.trim().split(/\s+as\s+/)[0] ?? '')
  return names.filter(Boolean)
}

function moduleProblems(name: string, content: string): string[] {
  return moduleNames(content)
    .filter((module) => !SAFE_MODULES.has(module))
    .map((module) => `${name}: o módulo ${module} não é permitido em scripts (só cálculo local)`)
}

function fileProblems(name: string, content: string, code: string): string[] {
  const problems: string[] = []
  const requires = content.match(/\brequire\s*\(/g)?.length ?? 0
  if (requires > (content.match(/\brequire\(\s*['"][^'"]+['"]\s*\)/g)?.length ?? 0))
    problems.push(`${name}: require com argumento dinâmico não é permitido`)
  if (FILE_WRITE.test(content)) problems.push(`${name}: o script grava ou apaga arquivos`)
  if (OUTSIDE_READ.test(content))
    problems.push(`${name}: o script lê fora da pasta atual; leia arquivos declarados ou $FONTES`)
  if (ENDLESS.test(code)) problems.push(`${name}: o script tem um laço sem fim`)
  return problems
}

/** Reasons a declared script is not purely local computation. Empty means it may be run. */
export function codeProblems(name: string, raw: string): string[] {
  const content = withoutComments(raw)
  const code = content.replace(STRING, '""')
  const problems: string[] = []
  const network = NETWORK.exec(code)?.[0] ?? ADDRESS.exec(content)?.[0]
  if (network)
    problems.push(
      `${name}: o script usa ${network.trim()}; scripts em arquivos fazem só cálculo local (token, HMAC, leitura de arquivo). Requisições vão em comandos curl, pedidos de rajada ou roteiros de navegador`,
    )
  const process = PROCESS.exec(code)?.[0]
  if (process)
    problems.push(`${name}: o script usa ${process.trim()}, que executa processos ou código`)
  problems.push(...moduleProblems(name, content))
  return [...problems, ...fileProblems(name, content, code)]
}
