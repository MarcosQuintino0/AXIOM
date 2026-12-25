import { type ChildProcess, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { stripVTControlCharacters } from 'node:util'

import { isRecord } from '../../../../contracts/record.js'

const PROCESS_LIMIT_MS = 15 * 60_000
const CASE_TAG = /^[A-Z][\w-]*-\d+$/
const RUNNER_PACKAGE = '@playwright/test'
/** Written by tools/prova/chamadas.ts of the suite when a test fails. */
const CALLS_ATTACHMENT = 'chamadas-da-tela'

export interface TestResult {
  id: string
  title: string
  passed: boolean
  errors: string[]
  duration: number
  /** Calls of the screen that the server answered with 5xx, from the attachment of a failure. */
  serverErrors: string[]
}

export interface Round {
  tests: Map<string, TestResult>
  /** Errors outside any test: configuration, imports or the runner itself. */
  problems: string[]
}

/** Stop the runner and everything it started. A process that is already gone is not an error. */
function stopTree({ pid, stdout, stderr }: ChildProcess) {
  stdout?.destroy()
  stderr?.destroy()
  if (!pid) return
  if (process.platform === 'win32') {
    const command = ['/pid', String(pid), '/t', '/f']
    spawn('taskkill', command, { stdio: 'ignore' }).on('error', () => undefined)
    return
  }
  try {
    process.kill(-pid, 'SIGKILL')
  } catch (error) {
    // ESRCH: the whole group had already ended.
    if (!(error instanceof Error && 'code' in error && error.code === 'ESRCH')) throw error
  }
}

function execute(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv) {
  return new Promise<{ code: number; output: string }>((done, fail) => {
    const shell = args.length === 0
    // On POSIX the child leads its own group, so that the whole tree can be stopped at once.
    const detached = process.platform !== 'win32'
    const child = spawn(command, args, { cwd, env, shell, detached })
    let output = ''
    const collect = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-20_000)
    }
    const interrupt = () => {
      stopTree(child)
      settle()
      fail(new Error('Interrupted: the test run was stopped'))
    }
    const limit = setTimeout(() => {
      stopTree(child)
      finish(1, output + '\nTime limit reached: the run was stopped')
    }, PROCESS_LIMIT_MS)
    const settle = () => {
      clearTimeout(limit)
      process.off('SIGINT', interrupt)
      process.off('SIGTERM', interrupt)
    }
    const finish = (code: number, text: string) => {
      settle()
      done({ code, output: text })
    }
    process.once('SIGINT', interrupt)
    process.once('SIGTERM', interrupt)
    child.stdout.on('data', collect)
    child.stderr.on('data', collect)
    child.on('error', (error) => finish(1, error.message))
    child.on('close', (code) => finish(code ?? 1, output))
  })
}

/** Type check and lint with the suite's own `conferir` script. */
export async function lintSuite(suite: string) {
  const { code, output } = await execute('npm run conferir', [], suite, process.env)
  return {
    ok: code === 0,
    output: stripVTControlCharacters(output).split('\n').filter(Boolean).slice(-12),
  }
}

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const record = (value: unknown) => (isRecord(value) ? value : {})
const message = (value: unknown) => stripVTControlCharacters(String(record(value).message ?? ''))

function serverErrors(result: Record<string, unknown>) {
  const calls = list(result.attachments)
    .map(record)
    .find(({ name }) => name === CALLS_ATTACHMENT)
  const text = Buffer.from(String(calls?.body ?? ''), 'base64').toString('utf8')
  const failed = text.split('\n').flatMap((line) => /^(\S+ \S+ 5\d\d)\b/.exec(line)?.[1] ?? [])
  return [...new Set(failed)].slice(0, 5)
}

function testResult(spec: Record<string, unknown>): TestResult {
  const title = String(spec.title)
  // One entry for each configured browser: a failure in any of them is the result of the case.
  const results = list(spec.tests).map((item) => record(list(record(item).results).at(-1)))
  const last = results.find(({ status }) => status !== 'passed') ?? results[0] ?? {}
  const errors = list(last.errors).map(message)
  return {
    // The report lists tags without the "@".
    id:
      list(spec.tags)
        .map(String)
        .find((tag) => CASE_TAG.test(tag)) ?? title,
    title,
    passed: last.status === 'passed',
    errors: errors.length || last.status === 'passed' ? errors : [String(last.status)],
    duration: Number(last.duration ?? 0),
    serverErrors: serverErrors(last),
  }
}

function specs(suite: unknown): Record<string, unknown>[] {
  const node = record(suite)
  return [...list(node.specs).map(record), ...list(node.suites).flatMap(specs)]
}

/** Read Playwright's JSON report. */
function parseReport(value: unknown): Round {
  const report = record(value)
  const results = list(report.suites).flatMap(specs).map(testResult)
  return {
    tests: new Map(results.map((item) => [item.id, item])),
    problems: list(report.errors).map(message),
  }
}

export interface RunOptions {
  suite: string
  folder: string
  workers: number
  env?: Record<string, string>
  ids?: string[]
  seed?: number
}

function runnerArguments(options: RunOptions, cli: string) {
  const args = [cli, 'test', '--reporter=json', '--retries=0', `--workers=${options.workers}`]
  args.push('--output=' + join(options.folder, 'saida'))
  if (options.seed !== undefined) args.push(`--shuffle=${options.seed}`)
  if (options.ids) {
    const ids = options.ids.map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    args.push(`--grep=@(?:${ids.join('|')})(?![\\w-])`)
  }
  return args
}

/** Run the suite's installed Playwright once and return one result per case. */
export async function runTests(options: RunOptions): Promise<Round> {
  const require = createRequire(join(options.suite, 'package.json'))
  const cli = join(dirname(require.resolve(RUNNER_PACKAGE + '/package.json')), 'cli.js')
  mkdirSync(options.folder, { recursive: true })
  const report = join(options.folder, 'resultado.json')
  const env = { ...process.env, ...options.env, PLAYWRIGHT_JSON_OUTPUT_NAME: report }
  const { output } = await execute(
    process.execPath,
    runnerArguments(options, cli),
    options.suite,
    env,
  )
  if (!existsSync(report))
    return { tests: new Map(), problems: [stripVTControlCharacters(output).slice(-600)] }
  return parseReport(JSON.parse(readFileSync(report, 'utf8')))
}
