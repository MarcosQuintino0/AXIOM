/** Helper scripts declared in arquivos do local computation only: no network, no processes. */

const SAFE_MODULES = new Set(
  'crypto node:crypto path node:path util node:util buffer node:buffer fs node:fs hashlib hmac base64 json re time datetime math struct binascii itertools string secrets sys argparse'.split(
    ' ',
  ),
)
const NETWORK =
  /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|undici|axios|urllib\d?|requests?|httpx|aiohttp|socket|asyncio|URL)\b|https?:\/\/|\/\/[\w-]+\.[\w-]+/
const PROCESS =
  /child_process|subprocess|os\.system|os\.popen|\beval\s*\(|\b(?:execSync|execFileSync|execFile|spawnSync|spawn)\b|os\.exec\w*|\bFunction\s*\(|__import__|worker_threads|\bimport\s*\(/
const FILE_WRITE =
  /\b(?:writeFile\w*|appendFile\w*|unlink\w*|rm|rmSync|rmdir\w*|rename\w*|mkdir\w*|copyFile\w*|chmod\w*|symlink\w*)\s*\(|\bopen\s*\([^)]*['"][wax+]/

function moduleNames(content: string): string[] {
  const names: string[] = []
  const patterns = [
    /\bfrom\s+['"]([^'"]+)['"]/g,
    /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g,
    /^\s*import\s+['"]([^'"]+)['"]/gm,
    /^\s*(?:from|import)\s+([\w.]+)/gm,
  ]
  for (const pattern of patterns)
    for (const match of content.matchAll(pattern)) names.push(match[1] ?? '')
  return names
}

function moduleProblems(name: string, content: string): string[] {
  return moduleNames(content)
    .filter((module) => !SAFE_MODULES.has(module))
    .map((module) => `${name}: o módulo ${module} não é permitido em scripts (só cálculo local)`)
}

/** Reasons a declared script is not purely local computation. Empty means it may be run. */
export function codeProblems(name: string, content: string): string[] {
  const problems: string[] = []
  const network = NETWORK.exec(content)?.[0]
  if (network)
    problems.push(
      `${name}: o script usa ${network}; scripts em arquivos fazem só cálculo local (token, HMAC, leitura de arquivo). Requisições vão em comandos curl, pedidos de rajada ou roteiros de navegador`,
    )
  const process = PROCESS.exec(content)?.[0]
  if (process)
    problems.push(`${name}: o script usa ${process.trim()}, que executa processos ou código`)
  problems.push(...moduleProblems(name, content))
  const requires = content.match(/\brequire\s*\(/g)?.length ?? 0
  if (requires > (content.match(/\brequire\(\s*['"][^'"]+['"]\s*\)/g)?.length ?? 0))
    problems.push(`${name}: require com argumento dinâmico não é permitido`)
  if (FILE_WRITE.test(content)) problems.push(`${name}: o script grava ou apaga arquivos`)
  return problems
}
