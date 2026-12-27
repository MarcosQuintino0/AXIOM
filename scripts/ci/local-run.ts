/** Run the local check steps, side by side when memory allows, and keep the time of each one. */
import { spawn } from 'node:child_process'
import { freemem } from 'node:os'

export interface Step {
  name: string
  /** Arguments of the Node process. */
  args: string[]
  /** Estimate of the memory the step uses, in MB. */
  mb: number
  cwd?: string
}

export interface Result {
  name: string
  ok: boolean
  ms: number
}

const MOST_AT_ONCE = 3
const MARGIN_MB = 512

/** Elapsed time as printed by the check. */
export const seconds = (ms: number) => (ms / 1000).toFixed(1) + ' s'

/** Output is held until the step ends when other steps share the terminal. */
function execute(step: Step, alone: boolean, print = console.log): Promise<Result> {
  const start = performance.now()
  const stdio = alone ? 'inherit' : 'pipe'
  if (alone) print('\n== ' + step.name)
  return new Promise((done) => {
    const child = spawn(process.execPath, step.args, {
      cwd: step.cwd,
      // Inside another node:test run this variable would hide the failures of a nested one.
      env: { ...process.env, NODE_TEST_CONTEXT: undefined },
      stdio: ['ignore', stdio, stdio],
    })
    const chunks: Buffer[] = []
    for (const stream of [child.stdout, child.stderr])
      stream?.on('data', (data: Buffer) => chunks.push(data))
    const finish = (code: number | null, problem = '') => {
      const ms = performance.now() - start
      const ok = code === 0
      const text = Buffer.concat(chunks).toString().trimEnd()
      if (!alone) print('\n== ' + step.name + '\n' + [text, problem].filter(Boolean).join('\n'))
      print((ok ? 'ok ' : 'FALHOU ') + step.name + ' (' + seconds(ms) + ')')
      done({ name: step.name, ok, ms })
    }
    child.on('error', (error) => finish(1, error.message))
    child.on('close', (code) => finish(code))
  })
}

/**
 * Start every step, never more than the budget at once. All of them run even if one fails, and the
 * results keep the order of the steps, not the order they ended in.
 */
export async function together(
  steps: Step[],
  budget = freemem() / 2 ** 20 - MARGIN_MB,
  print = console.log,
) {
  // A step only takes over the terminal when nothing else is printing to it.
  const alone = steps.length === 1 && print === console.log
  const results: Result[] = []
  const waiting = steps.map((step, order) => ({ step, order }))
  const running = new Map<Promise<void>, number>()
  const used = () => [...running.values()].reduce((total, mb) => total + mb, 0)
  const fits = ({ step }: { step: Step }) => !running.size || used() + step.mb <= budget
  while (waiting.length || running.size) {
    const index = running.size < MOST_AT_ONCE ? waiting.findIndex(fits) : -1
    const [next] = index < 0 ? [] : waiting.splice(index, 1)
    if (!next) {
      await Promise.race(running.keys())
      continue
    }
    const job: Promise<void> = execute(next.step, alone, print).then((result) => {
      results[next.order] = result
      running.delete(job)
    })
    running.set(job, next.step.mb)
  }
  return results
}

/** Test files run at once, as in the CI, except those listed as needing the machine alone. */
export function testSteps(
  label: string,
  files: string[],
  serial: Set<string>,
  tsx: string,
): Step[] {
  const workers = Math.min(4, Math.max(1, Math.floor(freemem() / (700 * 2 ** 20))))
  const groups = [
    { files: files.filter((file) => !serial.has(file)), workers, suffix: '' },
    { files: files.filter((file) => serial.has(file)), workers: 1, suffix: ', um por vez' },
  ]
  return groups
    .filter((group) => group.files.length)
    .map((group) => ({
      name: label + ' (' + group.files.length + group.suffix + ')',
      args: ['--import', tsx, '--test', '--test-concurrency=' + group.workers, ...group.files],
      mb: 0,
    }))
}
