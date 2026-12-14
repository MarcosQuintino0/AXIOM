import { spawnSync } from 'node:child_process'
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

/** Execute fixed scripts through npm's JS entrypoint, without accepting stale evidence. */
export function runGate(rule: Gate, npmPath: string, commands: ReadonlySet<string>): Result {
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
  const child = spawnSync(process.execPath, [npmPath, 'run', rule.command], {
    stdio: 'inherit',
    env: process.env,
  })
  const durationMs = Math.round(performance.now() - start)
  const warnings = path ? readWarnings(path) : []
  if (!warnings || child.error || child.signal || child.status === null)
    return { ...missing, durationMs }
  return {
    ...rule,
    status: child.status === 0 ? 'passed' : 'failed',
    durationMs,
    exitCode: child.status,
    warnings,
  }
}
