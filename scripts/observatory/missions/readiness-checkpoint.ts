/**
 * Durable failure guard for readiness probes and queued mission tasks. State lives in one folder
 * per context (client, version, mode, environment); a directory created atomically serves as the
 * cross-process lock, so two tasks never run the same probe at once.
 */
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { checked, closed, count, textValue } from '../validation.js'

/** Configuration whose failures are tracked together. */
export interface ReadinessContext {
  client: string
  version: string
  mode: string
  environment: string
}

type Kind = 'deterministic' | 'transient'

/** Normalized failure category; anything unrecognized is treated as deterministic. */
type Category =
  | 'interrupted'
  | 'executor-unavailable'
  | 'auth'
  | 'budget'
  | 'package-broken'
  | 'missing-file'
  | 'permission'
  | 'unproven-read'
  | 'transient'
  | 'repeated-transient'
  | 'unknown'

/** One recorded failure, identified by its context, stage and normalized category. */
interface Failure {
  stage: string
  category: Category
  kind: Kind
  detail: string
  at: string
}

/** Persisted state of one context. */
interface GuardState {
  context: ReadinessContext
  /** Every task or probe that was started, including those that later failed or crashed. */
  attempts: number
  failure: Failure | null
  transientRetries: number
  /** Recovery evidence already spent; the same evidence never releases a second attempt. */
  spent: string[]
  inFlight: { stage: string; at: string } | null
  /** Product actions by id: `pending` until a matching receipt is reconciled. */
  actions: Record<string, { status: 'pending' | 'reconciled'; receipt: string | null }>
}

const RULES: [RegExp, Category, Kind][] = [
  [/^executor interrupted/iu, 'interrupted', 'deterministic'],
  [/executor|executable|command not found|spawn/iu, 'executor-unavailable', 'deterministic'],
  [/\b40[13]\b|unauthori[sz]ed|forbidden|\bauth\b/iu, 'auth', 'deterministic'],
  [/budget|balance|quota|saldo|orçamento/iu, 'budget', 'deterministic'],
  [/package|manifest|perfil|hash|digest|link/iu, 'package-broken', 'deterministic'],
  [/enoent|not found|missing|ausente/iu, 'missing-file', 'deterministic'],
  [/eacces|eperm|read-only|not writable/iu, 'permission', 'deterministic'],
  [/marker|unproven/iu, 'unproven-read', 'deterministic'],
  [
    /\b(?:429|502|503)\b|rate.?limit|overloaded|time(?:d )?out|econnreset|econnrefused|\bunavailable\b|\blab\b/iu,
    'transient',
    'transient',
  ],
]

/** Map a raw error message to a stable category, so equivalent failures share one key. */
export function normalizeFailure(raw: string): { category: Category; kind: Kind } {
  const rule = RULES.find(([pattern]) => pattern.test(raw))
  return rule
    ? { category: rule[1], kind: rule[2] }
    : { category: 'unknown', kind: 'deterministic' }
}

function contextKey(context: ReadinessContext): string {
  const fields = [context.client, context.version, context.mode, context.environment]
  if (fields.some((field) => typeof field !== 'string' || field.trim() === ''))
    throw new Error('Readiness context needs client, version, mode and environment')
  return createHash('sha256').update(JSON.stringify(fields)).digest('hex').slice(0, 24)
}

function folder(root: string, context: ReadinessContext): string {
  const dir = join(root, contextKey(context))
  mkdirSync(dir, { recursive: true })
  return dir
}

function fresh(context: ReadinessContext): GuardState {
  return {
    context,
    attempts: 0,
    failure: null,
    transientRetries: 0,
    spent: [],
    inFlight: null,
    actions: {},
  }
}

function load(dir: string, context: ReadinessContext): GuardState {
  let raw: string
  try {
    raw = readFileSync(join(dir, 'state.json'), 'utf8')
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return fresh(context)
    throw error
  }
  const state = checked<GuardState>(JSON.parse(raw), stateSchema, 'Corrupt readiness checkpoint')
  if (contextKey(state.context) !== contextKey(context))
    throw new Error('Corrupt readiness checkpoint context')
  return state
}

const nullable = (schema: object) => ({ anyOf: [schema, { type: 'null' }] })
const stateSchema = closed({
  context: closed({
    client: textValue,
    version: textValue,
    mode: textValue,
    environment: textValue,
  }),
  attempts: count,
  failure: nullable(
    closed({
      stage: textValue,
      at: textValue,
      detail: textValue,
      category: { enum: [...RULES.map((rule) => rule[1]), 'unknown', 'repeated-transient'] },
      kind: { enum: ['deterministic', 'transient'] },
    }),
  ),
  transientRetries: count,
  spent: { type: 'array', items: textValue },
  inFlight: nullable(closed({ stage: textValue, at: textValue })),
  actions: {
    type: 'object',
    additionalProperties: closed({
      status: { enum: ['pending', 'reconciled'] },
      receipt: nullable(textValue),
    }),
  },
})

function save(dir: string, state: GuardState): void {
  checked(state, stateSchema, 'Invalid readiness checkpoint')
  const temporary = join(dir, `state.${randomUUID()}.tmp`)
  writeFileSync(temporary, JSON.stringify(state, null, 2) + '\n', { flag: 'wx' })
  renameSync(temporary, join(dir, 'state.json'))
}

/** Read the persisted state of a context without taking the lock. */
export function readGuard(root: string, context: ReadinessContext): GuardState {
  return load(folder(root, context), context)
}

// A timeout cannot establish that the owner died. Recovery requires an offline owner check.
function acquire(dir: string): string | null {
  const lock = join(dir, 'lock')
  try {
    mkdirSync(lock)
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST') return null
    throw error
  }
  const owner = JSON.stringify({ pid: process.pid, at: Date.now(), token: randomUUID() })
  writeFileSync(join(lock, 'owner.json'), owner)
  return owner
}

function release(dir: string, owner: string): void {
  if (readFileSync(join(dir, 'lock', 'owner.json'), 'utf8') !== owner)
    throw new Error('Readiness lock changed owner')
  rmSync(join(dir, 'lock'), { recursive: true, force: true })
}

function fail(state: GuardState, stage: string, detail: string): Failure {
  detail = detail.trim().slice(0, 1000) || 'unknown'
  const normalized = normalizeFailure(detail)
  const repeated = normalized.kind === 'transient' && state.transientRetries > 0
  const failure: Failure = repeated
    ? { stage, category: 'repeated-transient', kind: 'deterministic', detail, at: stamp() }
    : { stage, ...normalized, detail, at: stamp() }
  state.failure = failure
  if (failure.kind === 'deterministic') state.transientRetries = 0
  return failure
}

let sequence = 0
function stamp(): string {
  sequence += 1
  return `${new Date().toISOString()}#${sequence}`
}

/** A previous holder that died mid-probe leaves `inFlight`; record it as an interrupted failure. */
function heal(state: GuardState): void {
  if (!state.inFlight) return
  fail(
    state,
    state.inFlight.stage,
    `executor interrupted during probe started at ${state.inFlight.at}`,
  )
  state.inFlight = null
}

/** Options shared by the locked operations. */
export interface GuardOptions {
  root: string
}

async function locked<T>(
  options: GuardOptions,
  context: ReadinessContext,
  body: (state: GuardState, persist: () => void) => Promise<T> | T,
): Promise<T | { status: 'busy' }> {
  const dir = folder(options.root, context)
  const owner = acquire(dir)
  if (!owner) return { status: 'busy' }
  try {
    const state = load(dir, context)
    heal(state)
    const persist = () => save(dir, state)
    persist()
    return await body(state, persist)
  } finally {
    release(dir, owner)
  }
}

/** Outcome of a guarded probe. */
type ProbeOutcome =
  | { status: 'passed' }
  | { status: 'failed'; failure: Failure }
  | { status: 'cancelled'; reason: string }
  | { status: 'busy' }

/** Inputs of one guarded probe. */
interface ProbeRequest {
  stage: string
  /** Evidence that the cause of the recorded failure was corrected; ignored when nothing failed. */
  evidence: string | null
  balance: number
  cost: number
  reserve: () => Promise<boolean>
  run: () => Promise<void>
}

/** Reject malformed costs even when a caller bypasses the full readiness plan. */
export function funded(balance: number, cost: number): boolean {
  return Number.isFinite(balance) && Number.isFinite(cost) && cost >= 0 && balance >= cost
}

async function reserveProbe(reserve: ProbeRequest['reserve']): Promise<boolean> {
  try {
    return (await reserve()) === true
  } catch {
    return false
  }
}

function evidenceDigest(value: string | null): string {
  return createHash('sha256')
    .update(value?.trim() ?? '')
    .digest('hex')
}

function refusal(state: GuardState, request: ProbeRequest): string | null {
  if (!funded(request.balance, request.cost)) return 'insufficient balance for the probe'
  const failure = state.failure
  if (!failure) return null
  if (failure.category === 'repeated-transient') return 'retry exhausted for this configuration'
  if (!request.evidence?.trim() || state.spent.includes(evidenceDigest(request.evidence)))
    return `blocked by ${failure.category} at ${failure.stage}; needs new recovery evidence`
  return null
}

/**
 * Run one probe under the context lock. The attempt is counted and persisted before it starts,
 * a thrown error is persisted as a normalized failure, and a success clears the block.
 */
export async function guardedProbe(
  options: GuardOptions,
  context: ReadinessContext,
  request: ProbeRequest,
): Promise<ProbeOutcome> {
  checked(request.stage, textValue, 'Invalid readiness stage')
  return locked<ProbeOutcome>(options, context, async (state, persist) => {
    const reason = refusal(state, request)
    if (reason) return { status: 'cancelled', reason }
    if (!(await reserveProbe(request.reserve)))
      return { status: 'cancelled', reason: 'budget reservation refused' }
    if (state.failure) {
      state.spent.push(evidenceDigest(request.evidence))
      if (state.failure.kind === 'transient') state.transientRetries += 1
    }
    state.attempts += 1
    state.inFlight = { stage: request.stage, at: new Date().toISOString() }
    persist()
    try {
      await request.run()
    } catch (error) {
      state.inFlight = null
      const detail = error instanceof Error ? error.message : String(error)
      const failure = fail(state, request.stage, detail)
      persist()
      return { status: 'failed', failure }
    }
    Object.assign(state, { inFlight: null, failure: null, transientRetries: 0 })
    persist()
    return { status: 'passed' }
  })
}

/** Record a failure observed outside a probe, such as a deterministic check or a queued task. */
export async function recordFailure(
  options: GuardOptions,
  context: ReadinessContext,
  stage: string,
  detail: string,
): Promise<Failure | { status: 'busy' }> {
  return locked(options, context, (state, persist) => {
    if (state.failure && !state.failure.stage.startsWith('check:')) return state.failure
    const failure = fail(state, stage, detail)
    persist()
    return failure
  })
}

/** Admit a queued task: cancelled while its context holds a failure, counted when admitted. */
export async function admit(
  options: GuardOptions,
  context: ReadinessContext,
): Promise<{ status: 'admitted' } | { status: 'cancelled'; reason: string } | { status: 'busy' }> {
  return locked(options, context, (state, persist) => {
    if (state.failure)
      return {
        status: 'cancelled' as const,
        reason: `${state.failure.category} at ${state.failure.stage}`,
      }
    state.attempts += 1
    persist()
    return { status: 'admitted' as const }
  })
}

/** Reserve a new effect identity once. A receipt closes the identity permanently. */
export async function beginAction(
  options: GuardOptions,
  context: ReadinessContext,
  action: string,
): Promise<{ status: 'started' } | { status: 'refused'; reason: string } | { status: 'busy' }> {
  return locked(options, context, (state, persist) => {
    if (
      state.failure ||
      !action.trim() ||
      action !== action.trim() ||
      Object.hasOwn(Object.prototype, action)
    )
      return { status: 'refused' as const, reason: 'blocked or invalid action' }
    if (state.actions[action]?.status === 'reconciled')
      return { status: 'refused' as const, reason: 'action already reconciled' }
    if (state.actions[action]?.status === 'pending')
      return { status: 'refused' as const, reason: `action ${action} has no reconciled receipt` }
    state.actions[action] = { status: 'pending', receipt: null }
    state.attempts += 1
    persist()
    return { status: 'started' as const }
  })
}

/** Close a pending effect with its externally verified receipt. Reconciliation never reopens it. */
export async function reconcileAction(
  options: GuardOptions,
  context: ReadinessContext,
  action: string,
  receipt: string,
): Promise<boolean | { status: 'busy' }> {
  return locked(options, context, (state, persist) => {
    if (
      state.actions[action]?.status !== 'pending' ||
      receipt.trim() === '' ||
      [...receipt].length > textValue.maxLength
    )
      return false
    state.actions[action] = { status: 'reconciled', receipt }
    persist()
    return true
  })
}
