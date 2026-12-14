import assert from 'node:assert/strict'
import type { Server } from 'node:net'

import type { Mission, RunContext, RunState } from '../../src/core/types.js'

export function present<T>(value: T | null | undefined): T {
  assert.ok(value !== null && value !== undefined, 'Expected a value to be present')
  return value
}

export function port(server: Server): number {
  const address = server.address()
  assert.ok(address && typeof address === 'object', 'Expected a listening TCP server')
  return address.port
}

function missionFixture(fields: Partial<Mission> = {}): Mission {
  return {
    url: 'http://localhost:3211',
    prompt: 'QA fixture',
    mode: 'explore',
    ...fields,
  }
}

export function stateFixture(fields: Partial<RunState> = {}): RunState {
  return {
    id: 'test-session',
    missionHash: 'test-mission',
    opened: new Date().toISOString(),
    runs: [],
    events: [],
    hypotheses: [],
    contextCalls: 0,
    ...fields,
  }
}

export function runFixture(fields: {
  root?: string
  dir?: string
  mission?: Partial<Mission>
  state?: Partial<RunState>
}): RunContext {
  return {
    root: fields.root ?? '.',
    dir: fields.dir ?? '.',
    mission: missionFixture(fields.mission),
    state: stateFixture(fields.state),
    flush() {},
  }
}

export function record(value: unknown): Record<string, unknown> {
  assert.ok(
    value !== null && typeof value === 'object' && !Array.isArray(value),
    'Expected an object',
  )
  return value as Record<string, unknown>
}

export function field(value: unknown, key: string): unknown {
  return record(value)[key]
}

export function stringValue(value: unknown): string {
  assert.ok(typeof value === 'string', 'Expected a string')
  return value
}
