import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'

import type { Finding } from '../../contracts/security.js'

const MAX_BYTES = 5_000_000
const WINDOW = 3

function insideSource(path: string, sources: readonly string[]): boolean {
  const real = realpathSync(path)
  return sources.some((source) => {
    if (!existsSync(source)) return false
    const inside = relative(realpathSync(source), real)
    return inside !== '' && !inside.startsWith('..') && !isAbsolute(inside)
  })
}

/** The file a reference names, only when it really lies inside one of the sources. */
function locate(name: string, sources: readonly string[]): string | undefined {
  if (name.split(/[\\/]/).includes('..')) return undefined
  const bases = isAbsolute(name)
    ? ['']
    : sources.flatMap((source) => [source, resolve(source, '..')])
  for (const base of bases) {
    const candidate = base ? join(base, name) : name
    if (existsSync(candidate) && statSync(candidate).isFile() && insideSource(candidate, sources))
      return candidate
  }
  return undefined
}

function linesOf(path: string): string[] | undefined {
  return statSync(path).size > MAX_BYTES
    ? undefined
    : readFileSync(path, 'utf8')
        .replace(/\r?\n$/, '')
        .split(/\r?\n/)
}

const squash = (text: string) => text.replace(/\s+/g, ' ').trim()

function snippetProblem(lines: readonly string[], line: number, snippet: string): string {
  const wanted = squash(snippet)
  const around = squash(lines.slice(Math.max(0, line - 1 - WINDOW), line + WINDOW).join(' '))
  if (around.includes(wanted)) return ''
  const at = lines.findIndex((item) => squash(item).includes(wanted.split(' ')[0] ?? wanted))
  return `o trecho «${snippet.slice(0, 40)}» não aparece até ${WINDOW} linhas de ${line}${at >= 0 ? `; veja a linha ${at + 1}` : ''}`
}

/** Why one file:line reference does not match the sources. Empty when it does. */
function referenceProblem(
  label: string,
  ref: { arquivo: string; linha: number; trecho?: string | undefined },
  sources: readonly string[],
): string {
  const path = locate(ref.arquivo, sources)
  if (!path) return `${label} ${ref.arquivo}: o arquivo não existe nas fontes da missão`
  const lines = linesOf(path)
  if (!lines || ref.linha === 0) return ''
  if (ref.linha > lines.length)
    return `${label} ${ref.arquivo}:${ref.linha}: o arquivo tem só ${lines.length} linhas`
  const snippet = ref.trecho ? snippetProblem(lines, ref.linha, ref.trecho) : ''
  return snippet ? `${label} ${ref.arquivo}:${ref.linha}: ${snippet}` : ''
}

/**
 * Check every code reference of a finding (componentes and usos) against the mission sources: the
 * file exists, the line is inside it and, when a trecho is given, it sits within a few lines.
 */
export function referenceProblems(finding: Finding, sources: readonly string[]): string[] {
  if (!sources.length) return []
  const own = finding.componentes.map((item, index) =>
    referenceProblem(`${finding.id} componentes[${index}]`, item, sources),
  )
  const uses = finding.usos.map((text, index) => {
    const found = /^(\S+?):(\d+)\b/.exec(text.trim())
    return found
      ? referenceProblem(
          `${finding.id} usos[${index}]`,
          { arquivo: found[1] ?? '', linha: Number(found[2]) },
          sources,
        )
      : ''
  })
  return [...own, ...uses].filter(Boolean)
}
