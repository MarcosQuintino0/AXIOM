import { isRecord, requireThat } from '../../src/core/shared/assertions.js'
import type { Gate } from './policy.js'

interface Configuration {
  plans: Record<string, Gate[]>
  targets: Record<string, number>
  commands: Record<string, string>
  compiler: Record<string, unknown>
  lint: Record<string, number>[]
}

/** Git pathspecs for suite dispatch, worker isolation and experiment inputs. */
export const executionPaths = ['scripts/engineering', 'scripts/stability', 'scripts/ci']

function names(input: unknown): string[] {
  requireThat(
    Array.isArray(input) && input.every((value: unknown) => typeof value === 'string'),
    'Expected policy names',
  )
  return input
}

function limits(input: unknown) {
  requireThat(isRecord(input), 'Missing policy limits')
  return Object.entries(input).map(([key, value]) => {
    requireThat(typeof value === 'number' && Number.isFinite(value), 'Invalid limit for ' + key)
    return { key, value }
  })
}

function required(plans: Configuration['plans'], phase: string, command: string) {
  const profiles = phase === 'release' ? ['release'] : [phase, 'check', 'release']
  return profiles.every((profile) => {
    const matches = plans[profile]?.filter((rule) => rule.command === command)
    return matches?.length === 1 && matches[0]?.phase === phase && matches[0].level === 'blocker'
  })
}

function verifyProfiles(floor: Record<string, unknown>, current: Configuration) {
  const errors: string[] = []
  for (const phase of ['static', 'test', 'release']) {
    for (const command of names(floor[phase])) {
      if (!current.commands[command]?.trim() || !required(current.plans, phase, command))
        errors.push('Missing required gate: ' + command)
    }
  }
  return errors
}

/** Check effective values against each independently loaded floor, including the PR base. */
export function policyErrors(floor: unknown, current: Configuration) {
  requireThat(isRecord(floor) && isRecord(floor.commands), 'Invalid policy floor')
  const errors = verifyProfiles(floor, current)
  errors.push(...verifyLimits(floor, current))
  for (const option of names(floor.strict)) {
    if (current.compiler[option] !== true) errors.push('Compiler option: ' + option)
  }
  for (const [command, tokens] of Object.entries(floor.commands)) {
    if (!names(tokens).every((token) => current.commands[command]?.includes(token)))
      errors.push('Command changed: ' + command)
  }
  return errors
}

/** Compare floors separately so an edit to the baseline cannot silently lower future requirements. */
export function floorChanges(previous: unknown, next: unknown) {
  requireThat(
    isRecord(previous) && isRecord(next) && isRecord(previous.commands) && isRecord(next.commands),
    'Invalid policy floor',
  )
  const lost: string[] = []
  for (const key of ['static', 'test', 'release', 'strict']) {
    const current = names(next[key])
    for (const name of names(previous[key])) if (!current.includes(name)) lost.push(name)
  }
  lost.push(...compareLimits(previous, next))
  for (const [key, value] of Object.entries(previous.commands)) {
    const tokens = names(next.commands[key] ?? [])
    if (names(value).some((token) => !tokens.includes(token))) lost.push(key)
  }
  return lost
}

function verifyLimits(floor: Record<string, unknown>, current: Configuration) {
  const errors: string[] = []
  for (const { key, value } of limits(floor.coverage)) {
    if (!Number.isFinite(current.targets[key]) || (current.targets[key] ?? 0) < value)
      errors.push('Coverage minimum: ' + key)
  }
  for (const { key, value } of limits(floor.maximum)) {
    if (!current.lint.length || current.lint.some((rules) => (rules[key] ?? Infinity) > value))
      errors.push('Missing or relaxed lint rule: ' + key)
  }
  return errors
}

function compareLimits(previous: Record<string, unknown>, next: Record<string, unknown>) {
  const lost: string[] = []
  for (const name of ['maximum', 'coverage']) {
    const current = new Map(limits(next[name]).map((row) => [row.key, row.value]))
    for (const { key, value } of limits(previous[name])) {
      const limit = current.get(key)
      if (limit === undefined || (name === 'maximum' ? limit > value : limit < value))
        lost.push(key)
    }
  }
  return lost
}
