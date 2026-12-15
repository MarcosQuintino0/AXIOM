import type { Finding, FindingsFile, ScriptFile } from '../../../contracts/security.js'

const TRIM = 400

function writeFile(file: ScriptFile, index: number): string {
  const marker = `QA_EOF_${index}`
  return `cat > '${file.nome.replaceAll("'", '')}' <<'${marker}'\n${file.conteudo}\n${marker}`
}

function step(label: string, command: string): string {
  return [
    `echo "== ${label}"`,
    `{`,
    command,
    `} > .provas.tmp 2>&1; head -c ${TRIM} .provas.tmp; echo`,
  ].join('\n')
}

function restoreCommands(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-*]|\d+[.)])\s*/, '').trim())
    .filter((line) => /^(?:curl|curl\.exe)\b/.test(line))
}

function findingBlock(finding: Finding, counter: { next: number }): string[] {
  const lines = finding.poc.arquivos.map((file) => writeFile(file, counter.next++))
  finding.poc.passos.forEach((item, index) => {
    if (item.comando) lines.push(step(`${finding.id} passo ${index + 1}`, item.comando))
  })
  restoreCommands(finding.poc.restauracao).forEach((command, index) =>
    lines.push(step(`${finding.id} restauracao ${index + 1}`, command)),
  )
  return lines
}

/**
 * The exact runnable sequence a reader would execute: the preparation, then every confirmed or
 * probable finding's steps and restoration in order, each under an echo marker and trimmed to a
 * few hundred characters so one run stays compact.
 */
export function proofScript(file: FindingsFile): string {
  const counter = { next: 0 }
  const lines = [
    '#!/usr/bin/env bash',
    '# Rode UMA vez, em um laboratório recém-reiniciado: bash provas.sh',
    ...file.preparacao.arquivos.map((item) => writeFile(item, counter.next++)),
    ...file.preparacao.variaveis.flatMap((item) => [
      `echo "== preparacao ${item.nome}"`,
      item.bash,
    ]),
  ]
  for (const finding of file.achados.filter((item) => item.confianca !== 'hipotese'))
    lines.push(...findingBlock(finding, counter))
  lines.push('rm -f .provas.tmp')
  return lines.join('\n') + '\n'
}
