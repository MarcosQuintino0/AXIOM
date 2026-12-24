import { type ChildProcess, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { stripVTControlCharacters } from 'node:util'

import { isRecord } from '../../../../contracts/record.js'

const PROCESS_LIMIT_MS = 15 * 60_000
const RUNNER_PACKAGE = '@playwright/test'
/** Written by src/suporte/chamadas.ts of the suite when a test fails. */
const CALLS_ATTACHMENT = 'chamadas-da-tela'

export interface TestResult {
  id: string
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

/** Stop the runner and everything it started: a browser or npm left behind would hold the output. */
function stopTree(child: ChildProcess) {
  if (!child.pid) return
  if (process.platform === 'win32')
    spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' })
  else process.kill(-child.pid, 'SIGKILL')
}

function execute(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv) {
  return new Promise<{ code: number; output: string }>((done) => {
    const shell = args.length === 0
    const detached = process.platform !== 'win32'
    const child = spawn(command, args, { cwd, env, shell, detached })
    const limit = setTimeout(() => stopTree(child), PROCESS_LIMIT_MS)
    let output = ''
    const collect = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-20_000)
    }
    child.stdout.on('data', collect)
    child.stderr.on('data', collect)
    child.on('error', (error) => done({ code: 1, output: error.message }))
    child.on('close', (code) => {
      clearTimeout(limit)
      done({ code: code ?? 1, output })
    })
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
  const results = list(spec.tests).flatMap((item) => list(record(item).results).map(record))
  const last = results.at(-1) ?? {}
  const errors = list(last.errors).map(message)
  return {
    id: /\[([^\]]+)\]\s*$/.exec(title)?.[1] ?? title,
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
    args.push(`--grep=\\[(?:${ids.join('|')})\\](?:\\s|$)`)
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
