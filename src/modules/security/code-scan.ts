/**
 * Light checks for the node and python scripts an author declares in arquivos. They may compute
 * and make HTTP requests; they may not leave the scope, run shell commands or write elsewhere.
 */

export interface CodeFindings {
  errors: string[]
  warnings: string[]
}

const EXEC =
  /child_process|\bexecSync\b|\bspawn(?:Sync)?\b|\bexecFile\b|\bsubprocess\b|os\.system|os\.popen|os\.exec|\beval\s*\(|new Function\s*\(|\bvm\.run|worker_threads|pty\./
const RAW_NETWORK =
  /require\(\s*['"](?:node:)?(?:net|dgram|tls|dns)['"]\s*\)|from\s+['"](?:node:)?(?:net|dgram|tls|dns)['"]|import\(\s*['"](?:node:)?(?:net|dgram|tls|dns)['"]|^\s*import\s+(?:socket|smtplib|ftplib|telnetlib|paramiko|asyncssh)\b|from\s+(?:socket|smtplib|ftplib|paramiko)\s+import/m
const DESTRUCTIVE =
  /\bunlink(?:Sync)?\b|\brmSync\b|\brmdir(?:Sync)?\b|fs\.rm\b|os\.remove|os\.unlink|os\.rmdir|shutil\.rmtree|shutil\.move|\brenameSync\b/
const WRITES =
  /writeFile(?:Sync)?|appendFile(?:Sync)?|createWriteStream|\bopen\([^)]*,\s*['"][wax]|\.write_text|\.write_bytes/
const OUTSIDE_PATH = /['"](?:\/(?!\/)[^'"\s]*|~[^'"\s]*|[A-Za-z]:[\\/][^'"]*|(?:\.\.\/)+[^'"]*)['"]/
const URL_LITERAL = /(?:https?|wss?|ftp):\/\/[^\s'"`)<>\\]+/g
const LOOP = /\bwhile\s*\(\s*(?:true|1)\s*\)|\bwhile\s+(?:True|1)\s*:|\bfor\s*\(\s*;\s*;\s*\)/

interface Rule {
  message: string
  applies: (content: string) => boolean
}

const PY_NETWORK =
  /^\s*(?:import|from)\s+(?:requests|urllib(?:\.request|3)?|http\.client|httpx|aiohttp)\b|\burlopen\s*\(/m

const RULES: readonly Rule[] = [
  {
    message:
      'scripts Python só calculam; para requisições use curl, qa seguranca rajada ou um script node',
    applies: (content) => PY_NETWORK.test(content),
  },
  {
    message:
      'o script roda comandos de shell ou código dinâmico; use só requisições HTTP e cálculo',
    applies: (content) => EXEC.test(content),
  },
  {
    message: 'o script abre conexão que não é HTTP (net, tls, dns, socket); use fetch ou requests',
    applies: (content) => RAW_NETWORK.test(content),
  },
  { message: 'o script apaga ou move arquivos; remova', applies: (c) => DESTRUCTIVE.test(c) },
  {
    message: 'o script grava fora da pasta da execução; grave só em nomes simples',
    applies: (content) => WRITES.test(content) && OUTSIDE_PATH.test(content),
  },
  {
    message: 'o script tem um laço sem fim e sem saída; limite as repetições',
    applies: (content) =>
      LOOP.test(content) && !/\bbreak\b|\breturn\b|process\.exit|sys\.exit/.test(content),
  },
]

/** Findings about one script: errors for the hard rules, warnings for the rest. */
export function codeFindings(
  content: string,
  urlProblems: (url: string) => string[],
): CodeFindings {
  const errors: string[] = []
  const warnings: string[] = []
  errors.push(...RULES.filter((rule) => rule.applies(content)).map((rule) => rule.message))
  for (const url of content.match(URL_LITERAL) ?? []) {
    if (/[$%{]/.test(url.split('/')[2] ?? '')) continue
    errors.push(...urlProblems(url.replace(/[.,;]+$/, '')))
  }
  if (
    /\bfetch\s*\(|requests\.|urllib|http\.request|https\.request|axios/.test(content) &&
    !/process\.env|os\.environ|BASE/.test(content) &&
    !URL_LITERAL.test(content)
  )
    warnings.push(
      'o script faz requisições sem usar BASE nem URL literal; leia o alvo de process.env.BASE',
    )
  return { errors: [...new Set(errors)], warnings }
}
