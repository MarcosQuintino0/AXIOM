import { readdirSync } from 'node:fs'
import { join } from 'node:path'

import { requireThat as check } from '../../../core/shared/assertions.js'
import { EXCLUDED_SOURCE_DIRECTORIES } from '../adoption-layout.js'
import { safeEntry } from '../toolkit/files.js'
import { syntax, syntaxProblem } from './ast.js'
import { readText } from './files.js'
import type { Finding, Selection } from './model.js'
import { finding } from './model.js'
import { codeLines, measureFunctions } from './size-measure.js'

const SUPPORT_ROOT = 'src'
const SCRIPT = /\.[cm]?[jt]sx?$/i
const DECLARATION = /\.d(?:\.[^./]+)?\.[cm]?ts$/i

function problemAt(file: string, code: string, message: string) {
  return finding({ rule: 'QA-19', code, severity: 'blocker', message }, { file })
}

function isSupport(file: string, regular: boolean) {
  return regular && SCRIPT.test(file) && !DECLARATION.test(file)
}

function shouldSkip(name: string, file: string, specRoot: string) {
  return EXCLUDED_SOURCE_DIRECTORIES.has(name.toLowerCase()) || file === specRoot
}

function supportFiles({ project, specRoot }: Selection, problems: Finding[]) {
  const root = safeEntry(project, SUPPORT_ROOT)
  if (!root || specRoot === SUPPORT_ROOT) return []
  check(root.isDirectory(), 'Expected a support directory: ' + SUPPORT_ROOT)
  const queue = [SUPPORT_ROOT]
  const files: string[] = []
  for (const directory of queue) {
    for (const entry of readdirSync(join(project, directory), { withFileTypes: true })) {
      const file = directory + '/' + entry.name
      if (shouldSkip(entry.name, file, specRoot)) continue
      if (entry.isSymbolicLink())
        problems.push(problemAt(file, 'linked-entry', 'Linked entry was not measured'))
      else if (entry.isDirectory()) queue.push(file)
      else if (isSupport(file, entry.isFile())) files.push(file)
    }
  }
  return files.sort()
}

function measureSupport(project: string, file: string, problems: Finding[]) {
  let text: string | undefined
  try {
    text = readText(project, file)
  } catch (error) {
    if (!(error instanceof Error)) throw error
  }
  if (text === undefined) {
    problems.push(problemAt(file, 'unreadable-support', 'Unable to read the support file'))
    return []
  }
  const parsed = syntax({ file, text })
  const invalid = syntaxProblem(parsed)
  if (invalid) {
    const message = 'Unable to parse support file'
    problems.push({ ...invalid, code: 'invalid-support-syntax', message })
    return []
  }
  const { source } = parsed
  return [{ file, lines: codeLines(source, [source]), functions: measureFunctions(source) }]
}

/** Measure the support sources of the suite, reporting links and unreadable files as problems. */
export function inspectSupport(selection: Selection, problems: Finding[]) {
  return supportFiles(selection, problems).flatMap((file) =>
    measureSupport(selection.project, file, problems),
  )
}
