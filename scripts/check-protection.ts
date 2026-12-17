import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

import { ESLint } from 'eslint'

import { isRecord, requireThat } from '../src/core/shared/assertions.js'
import { targets } from './coverage/report.js'
import { plan } from './gates/policy.js'
import { executionPaths, floorChanges, policyErrors } from './gates/protection.js'

const floorPath = 'quality/minimum.json'
const read = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'))
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim()
function baseRevision() {
  const base = process.env.QA_BASE_SHA
  if (base) {
    requireThat(/^[0-9a-f]{40}$/.test(base), 'Invalid QA_BASE_SHA')
    return base
  }
  try {
    return git('merge-base', 'HEAD', 'origin/develop')
  } catch {
    return git('rev-parse', 'HEAD')
  }
}

function limit(rule: unknown, severity: number) {
  if (!Array.isArray(rule) || rule[0] !== severity) return
  const option: unknown = rule[1]
  const value = isRecord(option) ? option.max : option
  return typeof value === 'number' ? value : undefined
}

async function lintLimits(file: string, strict: ESLint, maintenance: ESLint) {
  const config: unknown = await strict.calculateConfigForFile(file)
  const inspection: unknown = await maintenance.calculateConfigForFile(file)
  const limits: Record<string, number> = {}
  for (const [rules, level] of [
    [config, 2],
    [inspection, 1],
  ] as const) {
    requireThat(isRecord(rules) && isRecord(rules.rules), 'Missing lint config: ' + file)
    for (const [key, rule] of Object.entries(rules.rules)) {
      const value = limit(rule, level)
      if (value !== undefined) limits[key] = value
    }
  }
  return limits
}

async function effective() {
  const pkg = read('package.json')
  const compiler = read('tsconfig.json')
  requireThat(
    isRecord(pkg) &&
      isRecord(pkg.scripts) &&
      isRecord(compiler) &&
      isRecord(compiler.compilerOptions),
    'Invalid config',
  )
  const commands: Record<string, string> = {}
  for (const [key, value] of Object.entries(pkg.scripts))
    if (typeof value === 'string') commands[key] = value
  const strict = new ESLint({ overrideConfigFile: 'eslint.quality.mjs' })
  const maintenance = new ESLint({ overrideConfigFile: 'eslint.maintenance.mjs' })
  const lint = await Promise.all(
    ['src/cli.ts', 'src/core/policy.ts', 'scripts/quality-gates.ts'].map((file) =>
      lintLimits(file, strict, maintenance),
    ),
  )
  const plans = Object.fromEntries(
    ['static', 'test', 'check', 'release'].map((profile) => [profile, plan(profile)]),
  )
  return { plans, targets, commands, compiler: compiler.compilerOptions, lint }
}

const base = baseRevision()
const floor = read(floorPath)
const config = await effective()
const errors = policyErrors(floor, config)
if (git('ls-tree', '--name-only', base, '--', floorPath)) {
  const previous: unknown = JSON.parse(git('show', base + ':' + floorPath))
  errors.push(...floorChanges(previous, floor).map((key) => 'Lowered policy floor: ' + key))
  errors.push(...policyErrors(previous, config))
}
const review = git(
  'diff',
  '--name-only',
  base,
  '--',
  '.github/workflows',
  'eslint*.mjs',
  'knip.json',
  'package.json',
  'tsconfig*.json',
  'quality',
  'scripts/gates',
  'scripts/coverage',
  ...executionPaths,
  'scripts/check-*.ts',
  'scripts/integrar.ts',
  'scripts/quality-gates.ts',
)
  .split('\n')
  .filter(Boolean)
mkdirSync('artifacts/engineering', { recursive: true })
writeFileSync(
  'artifacts/engineering/policy.json',
  JSON.stringify({ base, review, errors }, null, 2) + '\n',
)
if (review.length) console.log('Independent policy review required:', review.join(', '))
if (errors.length) throw new Error([...new Set(errors)].join('\n'))
console.log('Verified policy floor against ' + base)
