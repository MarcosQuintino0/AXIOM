import type {
  Finding,
  FindingsFile,
  ScriptFile,
  SecurityMission,
} from '../../../contracts/security.js'
import { burstRules } from '../burst.js'
import { fileNameProblems, idProblems, variableNameProblems } from '../poc-names.js'
import { declaredFile, isRestoreCommand, restoreLines, shQuote } from '../proof-text.js'
import { manualBrowserSteps } from './browser-steps.js'
import { type BurstRules, portableBurstScript } from './burst-script.js'

const TRIM = 400
const POWERSHELL = /^\s*(?:iwr|irm|invoke-webrequest|invoke-restmethod)\b/i

interface Context {
  mission: SecurityMission
  rules: BurstRules
  files: readonly ScriptFile[]
  counter: { next: number }
}

function guard(problems: string[]): void {
  if (problems.length) throw new Error('provas.sh: ' + problems.join('; '))
}

/** Print fixed text with printf, so nothing in it is read as shell. */
function say(text: string): string {
  return `printf '%s\\n' ${shQuote(text)}`
}

/** Write a declared file with printf: the content is data and never a heredoc to be read as shell. */
function writeFile(file: ScriptFile): string {
  guard(fileNameProblems(file.nome))
  return `printf '%s' ${shQuote(file.conteudo)} > ${shQuote(file.nome)}`
}

function step(label: string, command: string): string[] {
  return [
    say('== ' + label),
    '{',
    command,
    `} > .provas.tmp 2>&1`,
    `head -c ${TRIM} .provas.tmp`,
    'echo',
  ]
}

function proofStep(label: string, command: string, context: Context): string[] {
  if (/\bqa\s+seguranca\s+navegador\b/.test(command)) {
    const spec = declaredFile(command, 'roteiro', context.files)
    const steps = spec ? manualBrowserSteps(spec.conteudo) : []
    return [say('== ' + label), ...steps.map((item) => say('passo manual: ' + item))]
  }
  if (/\bqa\s+seguranca\s+rajada\b/.test(command)) {
    const spec = declaredFile(command, 'pedido', context.files)
    const script = spec ? portableBurstScript(spec.conteudo, context.rules) : undefined
    if (!script) return [say('== ' + label), say('passo manual: rode a rajada pela CLI do QA')]
    const name = `rajada-${context.counter.next++}.mjs`
    return [writeFile({ nome: name, conteudo: script }), ...step(label, `node ${name}`)]
  }
  if (POWERSHELL.test(command)) return [say('== ' + label), say('passo PowerShell: ' + command)]
  return step(label, command)
}

function restoration(finding: Finding, context: Context): { lines: string[]; resets: boolean } {
  const lines: string[] = []
  let resets = false
  restoreLines(finding.poc.restauracao).forEach((line, index) => {
    if (context.mission.comando_reset && line === context.mission.comando_reset.trim())
      resets = true
    else if (isRestoreCommand(line))
      lines.push(...step(`${finding.id} restauracao ${index + 1}`, line))
  })
  return { lines, resets }
}

function resetAndPrepare(label: string, context: Context): string[] {
  return context.mission.comando_reset
    ? [say('== ' + label), 'qa_reset', 'qa_prepare']
    : ['qa_prepare']
}

function findingBlock(finding: Finding, context: Context): string[] {
  guard(idProblems(finding.id))
  const own = { ...context, files: [...context.files, ...finding.poc.arquivos] }
  const lines = finding.poc.arquivos.map(writeFile)
  finding.poc.passos.forEach((item, index) => {
    if (item.comando)
      lines.push(...proofStep(`${finding.id} passo ${index + 1}`, item.comando, own))
  })
  const { lines: undo, resets } = restoration(finding, own)
  lines.push(...undo)
  if (resets)
    lines.push(...resetAndPrepare(`${finding.id} restauracao (reset do laboratório)`, own))
  return lines
}

function exportLine(file: FindingsFile): string {
  const names = file.preparacao.variaveis.map((item) => item.nome)
  return names.length ? 'export ' + names.join(' ') : ':'
}

function preparation(file: FindingsFile): string[] {
  const body = [
    ...file.preparacao.arquivos.map(writeFile),
    ...file.preparacao.variaveis.flatMap((item) => {
      guard(variableNameProblems(item.nome))
      return [say('== preparacao ' + item.nome), item.bash]
    }),
    exportLine(file),
    ':',
  ]
  return ['qa_prepare() {', ...body, '}']
}

function header(mission: SecurityMission): string[] {
  const lines = [
    '#!/usr/bin/env bash',
    '# Rode UMA vez, em um laboratório recém-reiniciado: bash provas.sh',
    'cd "$(dirname "$0")" || exit 1',
    'unset http_proxy https_proxy all_proxy no_proxy HTTP_PROXY HTTPS_PROXY ALL_PROXY NO_PROXY CURL_HOME',
    'curl() { command curl -q -g "$@"; }',
    `BASE=\${BASE:-${shQuote(mission.urls[0] ?? '')}}; export BASE`,
  ]
  const source = mission.fontes[0]
  if (source) lines.push(`FONTES=\${FONTES:-${shQuote(source)}}; export FONTES`)
  if (mission.comando_reset) lines.push('qa_reset() {', mission.comando_reset, '}')
  return lines
}

/**
 * The exact runnable sequence a reader would execute: the preparation, then every confirmed or
 * probable finding's steps and restoration in order, each under a printf marker and trimmed to a
 * few hundred characters so one run stays compact. Everything written to the script is a validated
 * name, a printf-quoted text or a command that already passed the proof guard. A restoration that
 * is the mission reset command resets the lab and prepares again, so later findings start fresh.
 */
export function proofScript(file: FindingsFile, mission: SecurityMission): string {
  const context: Context = {
    mission,
    rules: burstRules(mission),
    files: file.preparacao.arquivos,
    counter: { next: 1 },
  }
  const lines = [...header(mission), ...preparation(file)]
  if (mission.comando_reset) lines.push(say('== reset do laboratório'), 'qa_reset')
  lines.push('qa_prepare')
  for (const finding of file.achados.filter((item) => item.confianca !== 'hipotese'))
    lines.push(...findingBlock(finding, context))
  lines.push('rm -f .provas.tmp')
  return lines.join('\n') + '\n'
}
