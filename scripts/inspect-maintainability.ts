import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { relative } from 'node:path'

import { ESLint } from 'eslint'

import { isRecord } from '../src/contracts/record.js'

function symbols(file: string, entries: unknown) {
  if (!Array.isArray(entries)) throw new Error('Missing Knip entries')
  const notes: string[] = []
  for (const entry of entries) {
    if (!isRecord(entry) || typeof entry.name !== 'string') throw new Error('Invalid Knip entry')
    notes.push(file + ':' + String(entry.line) + ' · Knip · Check public usage of ' + entry.name)
  }
  return notes
}

function exportsReview() {
  const raw = execFileSync(
    process.execPath,
    [
      'node_modules/knip/bin/knip.js',
      '--include',
      'exports,types',
      '--reporter',
      'json',
      '--no-exit-code',
    ],
    { encoding: 'utf8' },
  )
  const data: unknown = JSON.parse(raw)
  if (!isRecord(data) || !Array.isArray(data.issues)) throw new Error('Missing Knip report')
  const notes: string[] = []
  for (const issue of data.issues) {
    if (!isRecord(issue) || typeof issue.file !== 'string') throw new Error('Invalid Knip issue')
    notes.push(...symbols(issue.file, issue.exports), ...symbols(issue.file, issue.types))
  }
  return notes
}

async function codeReview() {
  const engine = new ESLint({ overrideConfigFile: 'eslint.maintenance.mjs' })
  const results = await engine.lintFiles(['src', 'scripts'])
  return results.flatMap((result) => {
    if (result.errorCount) throw new Error('Cannot inspect ' + result.filePath)
    return result.messages.map(
      (message) =>
        relative(process.cwd(), result.filePath) +
        ':' +
        message.line +
        ' · ' +
        message.ruleId +
        ' · ' +
        message.message,
    )
  })
}
const warnings = [...exportsReview(), ...(await codeReview())]
mkdirSync('artifacts/engineering', { recursive: true })
writeFileSync(
  'artifacts/engineering/maintenance.json',
  JSON.stringify({ warnings }, null, 2) + '\n',
)
if (warnings.length) {
  console.warn(warnings.join('\n'))
  process.exitCode = 1
}
