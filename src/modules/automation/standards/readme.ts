import { isRecord } from '../../../contracts/record.js'
import { decode } from '../toolkit/files.js'
import { readText } from './files.js'
import type { Finding } from './model.js'
import { finding } from './model.js'

const README = 'README.md'
const MANIFEST = 'package.json'
const FENCE = /^\s*(`{3,}|~{3,})\s*([\w-]*)\s*$/
const SHELL = new Set([
  '',
  'sh',
  'bash',
  'shell',
  'powershell',
  'pwsh',
  'ps1',
  'cmd',
  'bat',
  'console',
])
const NPM_COMMAND =
  /^(?:\$\s+)?npm\s+(?:run(?:-script)?\s+([\w:.-]+)|(test)(?=\s|$))(?=\s|$)([^\r\n]*)$/i

function scriptName(text: string) {
  const [, explicit, shorthand, args] = NPM_COMMAND.exec(text.trim()) ?? []
  if (args?.split(/\s--\s/)[0]?.match(/(?:^|\s)--if-present(?:\s|$)/)) return undefined
  return explicit ?? shorthand
}

interface Fence {
  symbol: string
  length: number
  shell: boolean
}

function nextFence(delimiter: string, language: string, fence: Fence | undefined) {
  const symbol = delimiter.charAt(0)
  if (!fence) return { symbol, length: delimiter.length, shell: SHELL.has(language.toLowerCase()) }
  if (!language && symbol === fence.symbol && delimiter.length >= fence.length) return undefined
  return fence
}

function shellSnippets(line: string, fence: Fence | undefined) {
  return fence
    ? fence.shell
      ? [line]
      : []
    : Array.from(line.matchAll(/`([^`\r\n]+)`/g), (match) => match[1] ?? '')
}

function references(text: string) {
  const examples: { name: string; line: number }[] = []
  const source = text.replace(/<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\r\n]/g, ' '))
  let fence: Fence | undefined
  for (const [index, line] of source.split(/\r?\n/).entries()) {
    const [, delimiter, language] = FENCE.exec(line) ?? []
    if (delimiter && language !== undefined) {
      fence = nextFence(delimiter, language, fence)
      continue
    }
    const snippets = shellSnippets(line, fence)
    for (const snippet of snippets) {
      const name = scriptName(snippet)
      if (name) examples.push({ name, line: index + 1 })
    }
  }
  return examples
}

function scripts(project: string) {
  const text = readText(project, MANIFEST)
  const data = text === undefined ? undefined : decode(text)
  if (!isRecord(data)) return undefined
  return isRecord(data.scripts) ? data.scripts : {}
}

function manifest(project: string, notes: Finding[]) {
  try {
    const values = scripts(project)
    if (values) return values
  } catch (error) {
    if (!(error instanceof Error)) throw error
  }
  notes.push(
    finding(
      {
        rule: 'QA-22',
        code: 'unreadable-package',
        severity: 'blocker',
        message: 'Cannot verify README scripts without a readable package.json',
      },
      { file: MANIFEST },
    ),
  )
  return undefined
}

function readme(project: string, notes: Finding[]) {
  try {
    return readText(project, README)
  } catch (error) {
    if (!(error instanceof Error)) throw error
    notes.push(
      finding(
        {
          rule: 'QA-21',
          code: 'unreadable-readme',
          severity: 'review',
          message: 'Cannot read README.md for reproduction review',
        },
        { file: README },
      ),
    )
    return undefined
  }
}

/** Compare literal documented npm invocations to the project manifest without running scripts. */
export function checkDocumentation(project: string, notes: Finding[]) {
  const text = readme(project, notes)
  if (text === undefined) {
    if (!notes.some((note) => note.code === 'unreadable-readme'))
      notes.push(
        finding(
          {
            rule: 'QA-21',
            code: 'missing-readme',
            severity: 'review',
            message: 'Provide README.md with suite reproduction instructions',
          },
          { file: README },
        ),
      )
    return
  }
  const commands = references(text)
  if (!commands.length) return
  const available = manifest(project, notes)
  if (!available) return
  for (const { name, line } of commands) {
    const script = Object.hasOwn(available, name) ? available[name] : undefined
    if (typeof script !== 'string' || !script.trim()) {
      notes.push(
        finding(
          {
            rule: 'QA-22',
            code: 'missing-script',
            severity: 'blocker',
            message: 'README command refers to a missing npm script: ' + name,
          },
          { file: README, line },
        ),
      )
    }
  }
}
