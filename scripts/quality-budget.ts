import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

import { isRecord } from '../src/contracts/record.js'

export const LIMITS_FILE = 'quality/legacy-limits.json'
export type Limits = Record<string, Record<string, number>>
const allowedRule = /^(?:complexity|max-lines-per-function|max-depth|max-lines):/

/** Only old size and complexity findings are eligible. Types and dependencies always block. */
export function parseLimits(text: string): Limits {
  const budget: unknown = JSON.parse(text)
  if (!isRecord(budget)) throw new Error('Expected a lint budget object')
  const limits: Limits = {}
  for (const [path, rules] of Object.entries(budget)) {
    if (!/^src\/(context|modules|tools)\/[a-z0-9/-]+\.ts$/.test(path) || !isRecord(rules)) {
      throw new Error('Invalid legacy scope: ' + path)
    }
    const validated: Record<string, number> = {}
    for (const [key, value] of Object.entries(rules)) {
      if (
        !allowedRule.test(key) ||
        typeof value !== 'number' ||
        !Number.isSafeInteger(value) ||
        value < 1
      ) {
        throw new Error('Invalid lint limit: ' + path + ' ' + key)
      }
      validated[key] = value
    }
    limits[path] = validated
  }
  return limits
}

/** A reduction in one function cannot be spent on another function or rule. */
export function assertNoIncrease(base: Limits, proposed: Limits): void {
  const increases: string[] = []
  for (const [path, rules] of Object.entries(proposed)) {
    for (const [key, count] of Object.entries(rules)) {
      const previous = base[path]?.[key] ?? 0
      if (count > previous)
        increases.push(path + ' ' + key + ' (' + previous + ' -> ' + count + ')')
    }
  }
  if (increases.length) throw new Error('Cannot raise lint limits:\n' + increases.join('\n'))
}

/** Compare with the PR's actual base tree, even when the checkout is a synthetic merge. */
export function approvedLimits(baseSha: string | undefined): Limits {
  const proposed = parseLimits(readFileSync(LIMITS_FILE, 'utf8'))
  if (baseSha) {
    if (!/^[0-9a-f]{40}$/.test(baseSha)) throw new Error('Invalid base revision')
    const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim()
    // Only an initial adoption PR lacks this file in its base.
    if (git('ls-tree', '--name-only', baseSha, '--', LIMITS_FILE)) {
      const previous = parseLimits(git('show', baseSha + ':' + LIMITS_FILE))
      assertNoIncrease(previous, proposed)
    }
  }
  return proposed
}
