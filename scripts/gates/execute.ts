import { spawn } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'

import { isRecord } from '../../src/contracts/record.js'
import type { Gate, Result } from './policy.js'

function reportPath(command: string) {
  if (command === 'inspect:maintainability') return 'artifacts/engineering/maintenance.json'
  if (command === 'lint:integrity') return 'artifacts/engineering/integrity.json'
  return undefined
}

function parseWarnings(path: string): string[] | undefined {
  if (!existsSync(path)) return undefined
  const report: unknown = JSON.parse(readFileSync(path, 'utf8'))
  if (!isRecord(report) || !Array.isArray(report.warnings)) return undefined
  const values: unknown[] = report.warnings
  return values.every((entry): entry is string => typeof entry === 'string' && entry.length > 0)
    ? values
    : undefined
}

function readWarnings(path: string) {
  try {
    return parseWarnings(path)
  } catch (error) {
    console.error('Unable to read ' + path, error)
    return undefined
  }
}

/** Keep the output of simultaneous gates apart: each one is printed whole when it ends. */
async function launch(npmPath: string, command: string, buffered: boolean) {
  const child = spawn(process.execPath, [npmPath, 'run', command], {
    stdio: buffered ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    env: process.env,
  })
  const output: Buffer[] = []
  for (const stream of [child.stdout, child.stderr])
    stream?.on('data', (chunk: Buffer) => output.push(chunk))
  const code = await new Promise<number | null>((done) => {
    child.on('error', () => done(null))
    child.on('close', (status) => done(status))
  })
  if (buffered) process.stdout.write(Buffer.concat(output))
  return code
}

/** Execute fixed scripts through npm's JS entrypoint, without accepting stale evidence. */
export async function runGate(
  rule: Gate,
  npmPath: string,
  commands: ReadonlySet<string>,
  buffered = false,
): Promise<Result> {
  const start = performance.now()
  const path = reportPath(rule.command)
  const missing: Result = {
    ...rule,
    status: 'unavailable',
    durationMs: 0,
    exitCode: null,
    warnings: [],
  }
  if (!existsSync(npmPath) || !commands.has(rule.command)) return missing
  if (path) rmSync(path, { force: true })
  const exitCode = await launch(npmPath, rule.command, buffered)
  const durationMs = Math.round(performance.now() - start)
  const warnings = path ? readWarnings(path) : []
  if (!warnings || exitCode === null) return { ...missing, durationMs }
  return {
    ...rule,
    status: exitCode === 0 ? 'passed' : 'failed',
    durationMs,
    exitCode,
    warnings,
  }
}

// These only read source files. The others stay in order, because one of them rebuilds dist.
const independent = [['lint'], ['typecheck', 'lint:duplicates', 'lint:unused'], ['format:check']]

/** Queues of gates that can run at the same time, covering every rule exactly once. */
export function queues(rules: Gate[], together: boolean): Gate[][] {
  if (!together) return [rules]
  const apart = independent.map((names) => rules.filter((rule) => names.includes(rule.command)))
  const rest = rules.filter((rule) => !apart.flat().includes(rule))
  return [...apart, rest].filter((queue) => queue.length)
}

/** Run every rule and return the results in the order of the plan. */
export async function runGates(
  rules: Gate[],
  npmPath: string,
  commands: ReadonlySet<string>,
  together: boolean,
): Promise<Result[]> {
  const results = new Map<string, Result>()
  await Promise.all(
    queues(rules, together).map(async (queue) => {
      for (const rule of queue)
        results.set(rule.command, await runGate(rule, npmPath, commands, together))
    }),
  )
  return rules.flatMap((rule) => results.get(rule.command) ?? [])
}
