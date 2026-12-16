import { isRecord } from '../../../contracts/record.js'
import type {
  Finding,
  FindingsFile,
  ScriptFile,
  SecurityMission,
} from '../../../contracts/security.js'
import { burstRules, parseBurstText } from '../burst.js'
import {
  fileNameProblems,
  idProblems,
  isBuiltinVariable,
  variableNameProblems,
} from '../poc-names.js'
import { declaredFile, isRestoreCommand, restoreLines, shQuote } from '../proof-text.js'
import { canonicalCommand } from '../shell-grammar.js'
import { manualBrowserSteps } from './browser-steps.js'
import { burstFileName, type BurstRules, portableBurstScript } from './burst-script.js'
import { CALC_NAME, CALC_SCRIPT, usesCalc } from './calc-script.js'
import { GUARD_NAME, guardScript, usesGuard } from './guard-script.js'
import { FINAL_RESET, resetLast, resultMarker } from './library.js'

const TRIM = 400

interface Context {
  mission: SecurityMission
  rules: BurstRules
  files: readonly ScriptFile[]
  /** Finding being written and how many burst scripts it already has. */
  finding: { id: string; bursts: number }
}

function guard(problems: string[]): void {
  if (problems.length) throw new Error('provas.sh: ' + problems.join('; '))
}

/** Print fixed text with printf, so nothing in it is read as shell. */
function say(text: string): string {
  return `printf '%s\\n' ${shQuote(text)}`
}

/** Write a declared file with printf: the content is data and never a heredoc to be read as shell. */
function writeFile(file: ScriptFile, generated = false): string {
  if (!generated) guard(fileNameProblems(file.nome))
  return `printf '%s' ${shQuote(file.conteudo)} > "$QA_RUN"/${shQuote(file.nome)}`
}

/** The re-serialization of a command: provas.sh never carries the author's own text. */
function canonical(command: string): string {
  const result = canonicalCommand(command)
  guard(result.problems)
  return result.text
}

/** Case-insensitive sed word: [sS][eE]... */
const ci = (word: string) =>
  [...word].map((char) => (/[a-z]/.test(char) ? `[${char}${char.toUpperCase()}]` : char)).join('')
const SECRET_WORDS = [
  'password',
  'passwd',
  'passphrase',
  'api_key',
  'api-key',
  'apikey',
  'token',
  'secret',
  'segredo',
  'senha',
  'authorization',
  'auth',
  'set-cookie',
  'cookie',
  'bearer',
  'chave',
  'private_key',
  'private-key',
  'pwd',
  'credential',
  'sessionid',
  'jsessionid',
  'phpsessid',
  'db_pass',
  'db_password',
]

/** Lines that look like a secret are masked in the printed output of every step. */
const MASK_SED = [
  `s/((${SECRET_WORDS.map(ci).join('|')})[A-Za-z_]*["']? *[:=]? *["']?)[A-Za-z0-9+/=._~-]{8,}/\\1****/g`,
  `s/(^|[^A-Za-z])((${['pass', 'sid', 'session_id', 'session-id', 'sessid', 'access_key', 'accesskey', 'access-key', 'private key'].map(ci).join('|')})["']? *[:=] *["']?)[A-Za-z0-9+/=._~-]{6,}/\\1\\2****/g`,
  's#(://[^/@:[:space:]]+:)[^@[:space:]/]{4,}@#\\1****@#g',
  's/eyJ[A-Za-z0-9_-]{10,}[.][A-Za-z0-9_-]+[.][A-Za-z0-9_-]*/eyJ****/g',
  's/AKIA[0-9A-Z]{16}/AKIA****/g',
  's/(gh[pousr]_)[A-Za-z0-9]{20,}/\\1****/g',
  's/github_pat_[A-Za-z0-9_]{20,}/github_pat_****/g',
  's/((sk|rk|pk)_(live|test)_)[A-Za-z0-9]{8,}/\\1****/g',
  's/(xox[abprs]-)[A-Za-z0-9-]{10,}/\\1****/g',
  '/BEGIN [A-Z ]*PRIVATE KEY/,/END [A-Z ]*PRIVATE KEY/s/.*/(chave privada mascarada)/',
].join('\n')

function step(label: string, command: string, marker = ''): string[] {
  return [...stepBody(label, command), ...(marker ? [say('procure por: ' + marker)] : [])]
}

function stepBody(label: string, command: string): string[] {
  return [
    say('== ' + label),
    '{',
    canonical(command),
    '} > "$QA_TMP/out" 2>&1',
    `head -c ${TRIM} "$QA_TMP/out" | sed -E -f "$QA_TMP/mask.sed"`,
    'echo',
  ]
}

/** The variables a pedido reads are exported first: a step may have defined them. */
function pedidoExports(pedido: string): string[] {
  try {
    const spec = parseBurstText(pedido)
    const names = isRecord(spec) && Array.isArray(spec['variaveis']) ? spec['variaveis'] : []
    const valid = names.filter(
      (name): name is string => typeof name === 'string' && /^[A-Za-z_]\w*$/.test(name),
    )
    return valid.length ? ['export ' + valid.join(' ')] : []
  } catch {
    return []
  }
}

function proofStep(label: string, command: string, context: Context, marker: string): string[] {
  if (/\bqa\s+seguranca\s+navegador\b/.test(command)) {
    const spec = declaredFile(command, 'roteiro', context.files)
    const steps = spec ? manualBrowserSteps(spec.conteudo) : []
    return [say('== ' + label), ...steps.map((item) => say('passo manual: ' + item))]
  }
  if (/\bqa\s+seguranca\s+rajada\b/.test(command)) {
    const spec = declaredFile(command, 'pedido', context.files)
    const script = spec ? portableBurstScript(spec.conteudo, context.rules) : undefined
    if (!script)
      return [
        say('== ' + label),
        say(
          'passo manual: rode a rajada pela CLI do QA (sem script portátil: pedido fora de arquivos, JSON sem url, ou método que muda dados sem intensidade ativa)',
        ),
      ]
    context.finding.bursts++
    const name = burstFileName(context.finding.id, context.finding.bursts)
    return [
      ...pedidoExports(spec?.conteudo ?? ''),
      writeFile({ nome: name, conteudo: script }, true),
      ...step(label, `node ${name}`, marker),
    ]
  }
  return step(label, command, marker)
}

function restoration(finding: Finding, context: Context): { lines: string[]; resets: boolean } {
  const lines: string[] = []
  const reset = context.mission.comando_reset?.trim()
  let resets = Boolean(reset) && finding.poc.restauracao.trim() === reset
  restoreLines(finding.poc.restauracao).forEach((line, index) => {
    if (line === FINAL_RESET) return
    if (context.mission.comando_reset && line === context.mission.comando_reset.trim())
      resets = true
    else if (isRestoreCommand(line))
      lines.push(...step(`${finding.id} restauracao ${index + 1}`, line))
  })
  return { lines, resets }
}

/** The reset runs as a plain statement, so its own set -e is honored; a failure stops the script. */
const RESET_OR_STOP = [
  'qa_reset > "$QA_TMP/reset.log" 2>&1',
  'qa_rc=$?',
  "if [ \"$qa_rc\" -eq 0 ]; then printf '%s\\n' 'laboratório reiniciado (ok)'",
  'else sed -E -f "$QA_TMP/mask.sed" "$QA_TMP/reset.log" > reset-falhou.log; printf \'%s\\n\' \'laboratório reiniciado (falhou, veja reset-falhou.log); roteiro interrompido\'; exit 1; fi',
]

function resetAndPrepare(label: string): string[] {
  return [say('== ' + label), ...RESET_OR_STOP, 'qa_prepare']
}

function findingBlock(finding: Finding, context: Context): string[] {
  guard(idProblems(finding.id))
  const own = {
    ...context,
    files: [...context.files, ...finding.poc.arquivos],
    finding: { id: finding.id, bursts: 0 },
  }
  const lines = finding.poc.arquivos.map((item) => writeFile(item))
  finding.poc.passos.forEach((item, index) => {
    if (item.comando)
      lines.push(
        ...proofStep(`${finding.id} passo ${index + 1}`, item.comando, own, resultMarker(item)),
      )
  })
  const { lines: undo, resets } = restoration(finding, own)
  lines.push(...undo)
  const block = ['(', 'cd "$QA_RUN" || exit 1', ...lines, ')']
  if (resets && own.mission.comando_reset)
    block.push(...resetAndPrepare(`${finding.id} restauracao (reset do laboratório)`))
  return block
}

function calcFile(file: FindingsFile, rules: BurstRules): string[] {
  return [
    ...(usesCalc(file) ? [`printf '%s' ${shQuote(CALC_SCRIPT)} > "$QA_RUN"/${CALC_NAME}`] : []),
    ...(usesGuard(file)
      ? [`printf '%s' ${shQuote(guardScript(rules))} > "$QA_RUN"/${GUARD_NAME}`]
      : []),
  ]
}

function exportLine(file: FindingsFile): string {
  const names = file.preparacao.variaveis.map((item) => item.nome)
  return names.length ? 'export ' + names.join(' ') : ':'
}

function preparation(file: FindingsFile): string[] {
  const body = [
    ...file.preparacao.arquivos.map((item) => writeFile(item)),
    ...file.preparacao.variaveis.flatMap((item) => {
      if (isBuiltinVariable(item.nome)) return [say('== preparacao ' + item.nome), item.bash]
      guard(variableNameProblems(item.nome))
      return [say('== preparacao ' + item.nome), canonical(item.bash)]
    }),
    exportLine(file),
    ':',
  ]
  return ['qa_prepare() {', ...body, '}']
}

function header(mission: SecurityMission, resetDir: string): string[] {
  const lines = [
    '#!/usr/bin/env bash',
    '# Rode UMA vez, em um laboratório recém-reiniciado: bash provas.sh',
    'cd "$(dirname "$0")" || exit 1',
    'QA_RUN=$(pwd)',
    'unset http_proxy https_proxy all_proxy no_proxy HTTP_PROXY HTTPS_PROXY ALL_PROXY NO_PROXY CURL_HOME',
    'curl() { command curl -q -g "$@"; }',
    'QA_TMP=$(mktemp -d) || exit 1',
    'trap \'rm -rf "$QA_TMP"\' EXIT',
    `printf '%s\\n' ${shQuote(MASK_SED)} > "$QA_TMP/mask.sed"`,
    `BASE=\${BASE:-${shQuote(mission.urls[0] ?? '')}}; export BASE`,
  ]
  const source = mission.fontes[0]
  if (source) lines.push(`FONTES=\${FONTES:-${shQuote(source)}}; export FONTES`)
  if (mission.comando_reset)
    lines.push(
      'MISSAO_DIR="${QA_MISSAO_DIR:-}"',
      `[ -n "$MISSAO_DIR" ] || MISSAO_DIR=${shQuote(resetDir)}`,
      'qa_reset() (',
      '  set -e',
      '  cd "$MISSAO_DIR"',
      mission.comando_reset,
      ')',
    )
  return lines
}

/**
 * The exact runnable sequence a reader would execute: the preparation, then every confirmed or
 * probable finding's steps and restoration in order, each under a printf marker and trimmed to a
 * few hundred characters so one run stays compact. Everything written to the script is a validated
 * name, a printf-quoted text or a command that already passed the proof guard. A restoration that
 * is the mission reset command resets the lab and prepares again, so later findings start fresh.
 */
export function proofScript(file: FindingsFile, mission: SecurityMission, resetDir = '.'): string {
  const context: Context = {
    mission,
    rules: burstRules(mission),
    files: file.preparacao.arquivos,
    finding: { id: '', bursts: 0 },
  }
  const lines = [
    ...header(mission, resetDir),
    ...calcFile(file, context.rules),
    ...preparation(file),
  ]
  if (mission.comando_reset) lines.push(say('== reset do laboratório'), ...RESET_OR_STOP)
  lines.push('qa_prepare')
  const findings = resetLast(
    file.achados.filter((item) => item.confianca !== 'hipotese'),
    mission.comando_reset?.trim(),
  )
  for (const finding of findings) lines.push(...findingBlock(finding, context))
  if (mission.comando_reset && findings.some((item) => item.poc.restauracao.trim() === FINAL_RESET))
    lines.push(say('== reset do laboratório (ao final)'), ...RESET_OR_STOP)
  return lines.join('\n') + '\n'
}
