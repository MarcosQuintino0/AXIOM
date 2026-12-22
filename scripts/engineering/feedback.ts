import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { requireThat as check } from '../../src/core/shared/assertions.js'
import { git } from './base.js'
import { benchmark } from './benchmark.js'
import { measure } from './cases.js'
import { catalog, suggest } from './lessons.js'
import { telemetry } from './telemetry.js'
import { graphFor, impact, inventory, lanes, suiteLanes } from './test-plan.js'

function save(name: string, report: unknown) {
  const folder = 'artifacts/engineering'
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, name + '.json'), JSON.stringify(report, null, 2) + '\n')
}

function shadow(saveReport: typeof save) {
  const files = inventory(false)
  const base = process.env.QA_BASE_SHA
  let changes: string[] = []
  if (base && /^[a-f0-9]{40}$/.test(base)) {
    try {
      const diff = git('.', 'diff', '--no-renames', '--name-status', '-z', base, 'HEAD')
        .split('\0')
        .filter(Boolean)
      if (diff.every((value, i) => i % 2 || ['M', 'A'].includes(value)))
        changes = diff.filter((_, i) => i % 2)
    } catch {
      changes = []
    }
  }
  const safe =
    changes.length &&
    changes.every((file) => file.startsWith('src/modules/') || files.includes(file))
  const graph = safe
    ? graphFor(git('.', 'ls-files', '-z', '*.ts').split('\0').filter(Boolean))
    : new Map<string, string[]>()
  const plan = impact(files, changes, graph)
  const groups = lanes(files)
  const report = {
    base: base ?? null,
    head: git('.', 'rev-parse', 'HEAD'),
    runner: process.env.ImageVersion ?? null,
    attempt: process.env.GITHUB_RUN_ATTEMPT ?? null,
    changes,
    groups,
    scheduling: suiteLanes(files),
    ...plan,
  }
  saveReport('impact', report)
  return { full: plan.full, reason: plan.reason, files: plan.selected.length }
}

function attempt(id: string, number: string, saveReport: typeof save) {
  check(/^\d+$/.test(id) && /^\d+$/.test(number), 'Expected run and attempt numbers')
  const url = 'repos/MarcosQuintino0/QA-inteligence/actions/runs/' + id + '/attempts/' + number
  const load = (part: string): unknown =>
    JSON.parse(execFileSync('gh', ['api', url + part], { encoding: 'utf8' }))
  const report = telemetry(load(''), load('/jobs?per_page=100'))
  saveReport('run-' + id + '-' + number, report)
  return report
}

async function single(
  sample: boolean,
  workers: number,
  saveReport: typeof save,
  execute: typeof measure,
) {
  const files = inventory(sample)
  const row = await execute(files, workers)
  const passed = row.cases.size > 0 && [...row.cases.values()].every((value) => value === 'passed')
  const name = (sample ? 'quick-' : 'arm-') + Date.now()
  saveReport(name, {
    head: git('.', 'rev-parse', 'HEAD'),
    workers,
    ms: row.ms,
    files,
    scheduling: suiteLanes(files),
    passed,
    cases: Object.fromEntries(row.cases),
  })
  if (!passed) {
    process.exitCode = 1
    for (const [id, status] of row.cases) if (status !== 'passed') console.error(status, id)
  }
  return { name, passed, tests: row.cases.size, ms: row.ms }
}

async function paired(args: string[], saveReport: typeof save, execute: typeof measure) {
  const [mode, a, b] = args
  check(a && b && args.length === 3, 'Expected two parameters')
  if (mode === 'ci') return attempt(a, b, saveReport)
  check(
    mode === 'pilot' || mode === 'all',
    'Expected lessons, lessons-summary, shadow, quick, arm, ci, pilot or all',
  )
  const report = await benchmark(mode === 'pilot', Number(a), Number(b), execute)
  const name = mode + '-' + Date.now()
  saveReport(name, report)
  if (!report.passed) process.exitCode = 1
  return {
    name,
    clean: report.clean,
    passed: report.passed,
    metrics: report.metrics,
    tests: report.pairs[0]?.tests,
  }
}

function localCatalog(args: string[]) {
  if (args[0] === 'lessons-summary' && args.length !== 1) return null
  try {
    return catalog('.')
  } catch {
    return null
  }
}

/** Keep local suggestions separate from the closed projection saved for engineering. */
function lessonFeedback(args: string[], saveReport: typeof save) {
  const items = localCatalog(args)
  const summary = items
    ? { schema: 1, status: 'checked', observations: items.length }
    : { schema: 1, status: 'unavailable', observations: null }
  try {
    saveReport('lessons', summary)
  } catch {
    // Paths, source excerpts and callback diagnostics do not belong in the summary channel.
    throw new Error('Lesson summary unavailable')
  }
  check(items, 'Lesson summary unavailable')
  if (args[0] === 'lessons-summary') return summary
  const [, skill, ...query] = args
  return skill ? suggest(items, skill, query.join(' ')) : items.map((item) => item.id)
}

async function valueReport() {
  const { investigationValue } = await import('../observatory/investigation-value.js')
  const chunks: Buffer[] = []
  let size = 0
  check(!process.stdin.isTTY, 'Supply a study on standard input')
  for await (const chunk of process.stdin) {
    check(Buffer.isBuffer(chunk), 'Expected binary input')
    size += chunk.length
    check(size <= 64 * 1024, 'Study exceeds size limit')
    chunks.push(chunk)
  }
  let study: unknown
  try {
    study = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))
  } catch {
    throw new Error('Invalid study JSON')
  }
  return investigationValue(study)
}

/** Run engineering diagnostics without granting any merge or release decision. */
export async function feedback(args: string[], saveReport = save, execute = measure) {
  const [mode, a] = args
  if (mode === 'value' && args.length === 1) return valueReport()
  if (mode === 'lessons' || mode === 'lessons-summary') return lessonFeedback(args, saveReport)
  if (mode === 'shadow' && args.length === 1) return shadow(saveReport)
  if ((mode === 'quick' || mode === 'arm') && args.length === 2)
    return single(mode === 'quick', Number(a), saveReport, execute)
  return paired(args, saveReport, execute)
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await feedback(process.argv.slice(2)), null, 2))
}
