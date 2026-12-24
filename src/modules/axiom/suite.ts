import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type Command, run } from './command.js'
import { readReport, type TestResult } from './junit.js'
import type { Observation } from './probes.js'

const passed = 'Teste aprovado'
const variables = [
  'PATH SYSTEMROOT WINDIR COMSPEC PATHEXT TEMP TMP TMPDIR HOME USERPROFILE',
  'APPDATA LOCALAPPDATA LANG PLAYWRIGHT_BROWSERS_PATH',
]
  .join(' ')
  .split(' ')

/** Integration tokens and API keys never reach the tests. */
function environment(report: string): NodeJS.ProcessEnv {
  const kept = Object.entries(process.env).filter(([name]) =>
    variables.includes(name.toUpperCase()),
  )
  return { ...Object.fromEntries(kept), CI: '1', PLAYWRIGHT_JUNIT_OUTPUT_FILE: report }
}
/** Title of the test itself, without the groups that the report puts before it. */
const lastPart = (name: string) => name.split(' › ').at(-1) ?? name
const pattern = (names: string[]) =>
  names.map((name) => lastPart(name).replaceAll(/[\\^$.*+?()[\]{}|/]/g, String.raw`\$&`)).join('|')

export interface SuiteRequest {
  /** Local clone of the test repository. */
  folder: string
  /** Loopback origin of the product under test. */
  base: string
  tests: string[]
  signal: AbortSignal
}

async function answers(base: string) {
  try {
    const response = await fetch(base, { redirect: 'manual', signal: AbortSignal.timeout(3000) })
    await response.body?.cancel()
    return true
  } catch {
    return false
  }
}
async function once({ folder, tests, signal }: SuiteRequest, command: Command) {
  const area = await mkdtemp(join(tmpdir(), 'axiom-suite-'))
  try {
    const report = join(area, 'junit.xml')
    const cli = join(folder, 'node_modules', '@playwright', 'test', 'cli.js')
    const options = ['--reporter=junit', '--output=' + join(area, 'output')]
    await command(process.execPath, [cli, 'test', '--grep', pattern(tests), ...options], {
      cwd: folder,
      env: environment(report),
      timeout: 180_000,
      signal,
    })
    return readReport(await readFile(report, 'utf8'))
  } catch {
    return []
  } finally {
    await rm(area, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}

/** The same title may run in more than one browser project. One failure is enough. */
function named(results: TestResult[], name: string) {
  const same = results.filter((item) => item.name === name)
  const order = ['failed', 'skipped', 'passed'] as const
  return order.map((status) => same.find((item) => item.status === status)).find(Boolean)
}

/** A failure without a compared value, such as a lost connection, proves nothing. */
function outcome(result: TestResult | undefined) {
  if (result?.status === 'passed') return passed
  return result?.status === 'failed' && result.received !== result.expected ? result.received : ''
}
function step(order: number, result: TestResult | undefined) {
  if (!result) return `${order}ª rodada: o teste não produziu resultado.`
  if (result.status === 'passed') return `${order}ª rodada: o teste passou.`
  return `${order}ª rodada: ${result.message || 'o teste não passou'}. Esperado ${result.expected || 'não informado'}, retornado ${result.received || 'não informado'}.`
}
function compare(name: string, first: TestResult[], second: TestResult[]): Observation {
  const one = named(first, name)
  const two = named(second, name)
  const actual = outcome(one)
  const repeat = outcome(two)
  const expected = [one, two].find((item) => item?.status === 'failed')?.expected ?? passed
  const known = actual && repeat && expected && actual === repeat
  return {
    name,
    expected,
    actual,
    repeat,
    status: known ? (actual === expected ? 'passed' : 'failed') : 'unknown',
    steps: [step(1, one), step(2, two)],
  }
}

/** Run the chosen tests twice in the operator's clone and compare both results. */
export async function runSuite(
  request: SuiteRequest,
  command: Command = run,
): Promise<Observation[]> {
  const { folder, base, tests, signal } = request
  if (!tests.length) return []
  const missing = (reason: string) =>
    tests.map((name) => ({
      name,
      expected: passed,
      actual: '',
      repeat: '',
      status: 'unknown' as const,
      steps: [reason],
    }))
  if (!folder || !existsSync(join(folder, 'node_modules', '@playwright', 'test', 'cli.js')))
    return missing('Os testes não estão instalados na pasta local. Rode npm ci no repositório.')
  if (!base || !(await answers(base)))
    return missing('O produto não respondeu no endereço do laboratório. Nenhum teste rodou.')
  const first = await once(request, command)
  signal.throwIfAborted()
  const second = await once(request, command)
  signal.throwIfAborted()
  return tests.map((name) => compare(name, first, second))
}
