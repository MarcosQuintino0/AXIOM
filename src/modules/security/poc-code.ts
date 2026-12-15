/**
 * Helper scripts declared in arquivos do local computation only (HMAC, hash, parse a file). The
 * guard is an allowlist: only a few modules import, and the dynamic escape hatches are refused.
 * It is a guard against mistakes, not a sandbox against a hostile operator.
 */

const PYTHON_MODULES = new Set(
  'hashlib hmac base64 binascii json re time datetime math string struct sys urllib.parse uuid'.split(
    ' ',
  ),
)
const NODE_MODULES = new Set(
  'crypto buffer util fs path'.split(' ').flatMap((name) => [name, 'node:' + name]),
)
const NETWORK =
  /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|asyncio|Worker|SharedWorker|WebAssembly|Deno|Bun|navigator)\b|\bnew\s+URL\b|\bURL\s*\(/
const ADDRESS = /\bhttps?:\/\/|\bwss?:\/\//
const PYTHON_DYNAMIC =
  /\b(?:exec|eval|compile|__import__|globals|locals|getattr|setattr|delattr|vars|breakpoint)\s*\(|__(?!name__|main__)\w+__|\bsys\.(?:modules|path|meta_path)\b|from\s+sys\s+import[^\n]*\b(?:modules|path|meta_path)\b/
const NODE_DYNAMIC = new RegExp(
  [
    String.raw`\beval\b|\bFunction\b|\bimport\s*\(|\bReflect\b|\.constructor\b|__proto__|\brequire\s*\.`,
    String.raw`\bprocess\.(?:binding|dlopen|mainModule|_linkedBinding|kill|chdir)\b`,
    String.raw`\bprocess\.env\s*(?:\.\w+|\[[^\]]*\])\s*(?:=(?!=)|\+=)|delete\s+process\.env|Object\.assign\(\s*process\.env`,
    String.raw`\b(?:globalThis|global|window|self|this)\s*\[|child_process|worker_threads`,
  ].join('|'),
)
const PYTHON_WRITE = /\bopen\s*\([^()]*?,\s*(?:mode\s*=\s*)?['"][rbt]*[wax+][rbt+]*['"]/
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

/** Only readFileSync may be taken from fs, by name or through an alias. */
function fsProblems(content: string): boolean {
  const named = [
    /import\s*\{([^}]*)\}\s*from\s*['"](?:node:)?fs['"]/g,
    /(?:const|let|var)\s*\{([^}]*)\}\s*=\s*require\(\s*['"](?:node:)?fs['"]\s*\)/g,
  ].flatMap((pattern) => [...content.matchAll(pattern)])
  const badName = named.some((match) =>
    (match[1] ?? '').split(',').some((item) => {
      const imported = item.trim().split(/[:\s]/)[0]
      return imported !== '' && imported !== 'readFileSync'
    }),
  )
  const aliases = [
    /import\s+(?:\*\s+as\s+)?(\w+)\s+from\s+['"](?:node:)?fs['"]/g,
    /(?:const|let|var)\s+(\w+)\s*=\s*require\(\s*['"](?:node:)?fs['"]\s*\)/g,
  ].flatMap((pattern) => [...content.matchAll(pattern)].map((match) => match[1] ?? ''))
  const badAlias = aliases.some((alias) => {
    const total = content.match(new RegExp(`\\b${alias}\\b`, 'g'))?.length ?? 0
    const reads = content.match(new RegExp(`\\b${alias}\\.readFileSync\\b`, 'g'))?.length ?? 0
    return total !== reads + 1
  })
  const inline = /require\(\s*['"](?:node:)?fs['"]\s*\)\s*\.(?!readFileSync\b)/.test(content)
  return badName || badAlias || inline
}

function moduleProblems(name: string, content: string, python: boolean): string[] {
  const allowed = python ? PYTHON_MODULES : NODE_MODULES
  const problems = moduleNames(content)
    .filter((module) => !allowed.has(module))
    .map(
      (module) =>
        `${name}: o módulo ${module} não é permitido; scripts só importam ${python ? 'hashlib, hmac, base64, binascii, json, re, time, datetime, math, string, struct, sys, urllib.parse, uuid' : 'node:crypto, node:buffer, node:util, node:fs (só readFileSync), node:path'}`,
    )
  if (!python && fsProblems(content)) problems.push(`${name}: de fs só é permitido readFileSync`)
  return problems
}

function dynamicProblems(name: string, content: string, code: string, python: boolean): string[] {
  const problems: string[] = []
  const found = (python ? PYTHON_DYNAMIC : NODE_DYNAMIC).exec(code)?.[0]
  if (found)
    problems.push(
      `${name}: o script usa ${found.trim()}, que executa código ou burla a lista de módulos`,
    )
  const requires = content.match(/\brequire\s*\(/g)?.length ?? 0
  if (requires > (content.match(/\brequire\(\s*['"][^'"]+['"]\s*\)/g)?.length ?? 0))
    problems.push(`${name}: require com argumento dinâmico não é permitido`)
  return problems
}

/** Reasons a declared script is not purely local computation. Empty means it may be run. */
export function codeProblems(name: string, raw: string): string[] {
  const python = /\.pyw?$/i.test(name)
  const content = withoutComments(raw)
  const code = content.replace(STRING, '""')
  const problems: string[] = []
  const network = NETWORK.exec(code)?.[0] ?? ADDRESS.exec(content)?.[0]
  if (network)
    problems.push(
      `${name}: o script usa ${network.trim()}; scripts em arquivos fazem só cálculo local (token, HMAC, leitura de arquivo). Requisições vão em comandos curl, pedidos de rajada ou roteiros de navegador`,
    )
  problems.push(
    ...moduleProblems(name, content, python),
    ...dynamicProblems(name, content, code, python),
  )
  if (python && PYTHON_WRITE.test(content)) problems.push(`${name}: o script grava arquivos`)
  if (OUTSIDE_READ.test(content))
    problems.push(`${name}: o script lê fora da pasta atual; leia arquivos declarados ou $FONTES`)
  if (ENDLESS.test(code)) problems.push(`${name}: o script tem um laço sem fim`)
  return problems
}
