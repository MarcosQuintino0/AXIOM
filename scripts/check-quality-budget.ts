import { writeFileSync } from 'node:fs'
import { relative, sep } from 'node:path'

import { ESLint, type Linter } from 'eslint'
import ts from 'typescript'

import { approvedLimits, assertNoIncrease, type Limits, LIMITS_FILE } from './quality-budget.js'
import { measure } from './quality-metrics.js'

const eslint = new ESLint({ overrideConfigFile: 'eslint.quality.mjs' })

function collect(result: ESLint.LintResult, current: Limits) {
  const path = relative(process.cwd(), result.filePath).split(sep).join('/')
  const source = ts.createSourceFile(path, result.source ?? '', ts.ScriptTarget.Latest, true)
  const blocking: Linter.LintMessage[] = []
  for (const issue of result.suppressedMessages) {
    if (path !== 'src/context/safety.ts' || issue.ruleId !== 'no-control-regex') {
      blocking.push({ ...issue, message: 'Unapproved suppression: ' + issue.message })
    }
  }
  for (const issue of result.messages) {
    const metric = measure(source, issue)
    if (!metric) {
      blocking.push(issue)
      continue
    }
    const rules = (current[path] ??= {})
    rules[metric.key] = (rules[metric.key] ?? 0) + metric.amount
  }
  return { ...result, messages: blocking, errorCount: blocking.length, warningCount: 0 }
}

async function check() {
  const allowed = approvedLimits(process.env.QA_BASE_SHA)
  const current: Limits = {}
  const results = await eslint.lintFiles(['src', 'scripts', 'tests', 'examples'])
  const findings = results
    .filter((result) => result.messages.length || result.suppressedMessages.length)
    .map((result) => collect(result, current))
    .filter((result) => result.messages.length)
  if (findings.length) {
    const formatter = await eslint.loadFormatter('stylish')
    console.error(await formatter.format(findings))
    process.exitCode = 1
  }
  assertNoIncrease(allowed, current)
  if (process.argv.includes('--prune') && !findings.length) {
    writeFileSync(LIMITS_FILE, JSON.stringify(current, null, 2) + '\n')
  } else {
    try {
      assertNoIncrease(current, allowed)
    } catch {
      throw new Error(
        'Legacy complexity decreased. Run npm run lint:prune and commit the lower limits.',
      )
    }
  }
  console.log(
    'Tracked structural limits: ' +
      Object.values(current).reduce((total, rules) => total + Object.keys(rules).length, 0),
  )
}

await check()
