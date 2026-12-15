/** Patterns a proof of concept must never contain: destructive, high volume or beyond a minimal check. */
const UNSAFE: readonly [RegExp, string][] = [
  [/\brm\s+-[a-z]*r|\bdel\s+\/|Remove-Item\s+.*-Recurse|\bformat\s+[a-z]:/i, 'apaga arquivos'],
  [
    /\b(?:drop|truncate)\s+(?:table|database)|\bdelete\s+from\b(?!.*\bwhere\b)/i,
    'apaga dados do banco',
  ],
  [
    /xargs\s+-P|\bab\s+-n|\bwrk\b|\bhey\b|\bslowloris|\bhping|\bsiege\b|\bwhile\s+(?:true|\$true|:)|for\s*\(\s*;;|seq\s+\d+\s+(?:[6-9]\d|\d{3,})\b|\{\d+\.\.(?:[6-9]\d|\d{3,})\}|\b\d+\.\.(?:[6-9]\d|\d{3,})\b/i,
    'gera carga, adivinhação em laço ou mais de 50 repetições (use qa seguranca rajada para corridas)',
  ],
  [
    /\|\s*(?:ba|z)?sh\b|\brm\s+--recursive|\bdd\s+if=|Invoke-Expression|\biex\b|\bmkfs|\bshutdown\b/i,
    'executa código arbitrário ou altera o sistema',
  ],
  [
    /\bhydra\b|\bmedusa\b|\bsqlmap\b|\bmetasploit\b|\bmsfconsole\b|--os-shell|--dump|\bncrack\b/i,
    'usa ferramenta de ataque ou extração',
  ],
  [
    /\bnc\s+-l|\/dev\/tcp|bash\s+-i|reverse|\bcrontab\b|schtasks|New-Service|authorized_keys/i,
    'cria persistência ou conexão reversa',
  ],
  [
    /\bunion\s+(?:all\s+)?select\b|information_schema|pg_shadow|sqlite_master|mysql\.user|\bfrom\s+(?:users?|credentials?|accounts?|admins?|passwords?)\b/i,
    'consulta tabelas de usuários ou credenciais (prove a injeção SQL com contagem de linhas, ordem ou um marcador aritmético)',
  ],
  [
    /\/etc\/(?:passwd|shadow)|\/proc\/self\/environ|\.env\b|id_rsa|\.aws\/credentials|wp-config|web\.config/i,
    'lê arquivo sensível (prove o acesso a arquivos com um arquivo inofensivo, como /etc/hostname)',
  ],
  [
    /iam\/security-credentials|meta-data\/(?:iam|identity)|computeMetadata|\/credentials\b/i,
    'busca credenciais por SSRF (prove com a raiz ou o health de um serviço interno inofensivo)',
  ],
  [
    /\{\{[^}]*(?:__import__|__class__|__globals__|\bos\.|popen|subprocess|getRuntime|exec\(|system\()|\$\{[^}]*(?:Runtime|exec)|<%=?\s*(?:system|exec)/i,
    'executa comandos por injeção de template (prove com aritmética, como {{7*7}})',
  ],
]

const PLACEHOLDER =
  /PREENCHA|CHANGEME|\bTODO\b|\bFIXME\b|\bXXX+\b|<[A-Za-z_][\w -]*>|\b(?:SEU|SUA|YOUR)_[A-Z_]+|INSIRA|REPLACE_?ME/
const INLINE_CODE = /\b(?:python3?|node)\s+(?:-c|-e)\s+("(?:\\.|[^"\\])*"|'[^']*')/g
const EFFECTS =
  /\bos\.|subprocess|socket|shutil|\bexec|\beval|__import__|\bopen\(|\.write|unlink|child_process|require\(['"]fs/

function inlineCodeReasons(command: string): string[] {
  return [...command.matchAll(INLINE_CODE)]
    .filter((match) => (match[1]?.length ?? 0) > 200 || EFFECTS.test(match[1] ?? ''))
    .map(
      () =>
        'usa código embutido longo ou com efeitos (python -c, node -e); coloque o script em arquivos e rode o arquivo',
    )
}

/** Reasons a command must not appear in a proof of concept. Empty means acceptable. */
export function unsafeReasons(command: string): string[] {
  return [
    ...UNSAFE.filter(([pattern]) => pattern.test(command)).map(([, reason]) => reason),
    ...inlineCodeReasons(command),
  ]
}

/** Placeholders that a reader would have to fill in by hand. */
export function placeholderReasons(command: string): string[] {
  const found = PLACEHOLDER.exec(command)
  return found
    ? [
        `contém um valor a preencher (${found[0]}); obtenha-o por um comando em preparacao ou em um passo anterior`,
      ]
    : []
}
