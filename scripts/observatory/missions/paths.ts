/**
 * Open synthetic lab of six parallel flows that all apply the same additive
 * change to the first of two records. At most one flow can be injected with a
 * persistence fault; the receipt of every flow has the same shape and carries
 * no hint about which condition, if any, was injected.
 *
 * The module is pure: each call rebuilds its state from the seed, never keeps
 * state between calls and never mutates its inputs.
 */

const PATH_COUNT = 6
const DEADLINE_TICK = 2
const FAULTS = ['lost', 'duplicate', 'neighbor'] as const

/** Persistence faults a flow can be injected with. */
export type PathFault = (typeof FAULTS)[number]

/** Pair of record values: the target record first, its neighbor second. */
type Pair = [number, number]

/** Starting point of the lab. */
export interface PathSeed {
  system: string
  object: string
  /** Initial value of the first record; a non-negative safe integer. */
  before: number
  /** Initial value of the second record; a non-negative safe integer. */
  neighbor: number
  /** Additive change applied to the first record; a nonzero safe integer. */
  change: number
  /** Exactly six distinct, trimmed, non-empty flow names. */
  actions: readonly string[]
}

/** Fault injected into the flow whose action number equals `position` (1 to 6). */
export interface PathInjection {
  position: number
  fault: PathFault
}

/** Observable evidence of one flow run. */
export interface PathReceipt {
  system: string
  object: string
  action: number
  path: string
  before: [number, number]
  after: [number, number]
  reread: [number, number]
  tick: number
}

/** Oracle verdict: a proven effect, a proven healthy flow, or no proof either way. */
export type PathVerdict = 'effect' | 'healthy' | 'inconclusive'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isName(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value === value.trim()
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isActionNumber(value: unknown): value is number {
  return (
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= PATH_COUNT
  )
}

function isFault(value: unknown): value is PathFault {
  return FAULTS.some((fault) => fault === value)
}

function isDistinctNames(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length === PATH_COUNT &&
    value.every(isName) &&
    new Set(value).size === PATH_COUNT
  )
}

function parseAmounts(
  record: Record<string, unknown>,
): Pick<PathSeed, 'before' | 'neighbor' | 'change'> {
  const { before, neighbor, change } = record
  if (!isCount(before) || !isCount(neighbor)) {
    throw new RangeError('Invalid seed: before and neighbor must be non-negative safe integers')
  }
  if (typeof change !== 'number' || !Number.isSafeInteger(change) || change === 0) {
    throw new RangeError('Invalid seed: change must be a nonzero safe integer')
  }
  if (!isCount(before + 2 * change) || !isCount(neighbor + change)) {
    throw new RangeError('Invalid seed: resulting values must stay safe integers')
  }
  return { before, neighbor, change }
}

function parseSeed(value: unknown): PathSeed {
  if (!isRecord(value)) {
    throw new TypeError('Invalid seed: expected an object')
  }
  const { system, object, actions } = value
  if (!isName(system) || !isName(object)) {
    throw new TypeError('Invalid seed: system and object must be trimmed non-empty strings')
  }
  if (!isDistinctNames(actions)) {
    throw new RangeError(
      `Invalid seed: actions must be ${PATH_COUNT} distinct trimmed non-empty names`,
    )
  }
  return { system, object, actions: [...actions], ...parseAmounts(value) }
}

function parseAction(value: unknown): number {
  if (!isActionNumber(value)) {
    throw new RangeError(`Invalid action: expected an integer from 1 to ${PATH_COUNT}`)
  }
  return value
}

function parseInjection(value: unknown): PathInjection | null {
  if (value === null) {
    return null
  }
  if (!isRecord(value)) {
    throw new TypeError('Invalid injection: expected an object or null')
  }
  const { position, fault } = value
  if (!isActionNumber(position) || !isFault(fault)) {
    throw new RangeError('Invalid injection: unknown position or fault')
  }
  return { position, fault }
}

function pathName(seed: PathSeed, action: number): string | undefined {
  return seed.actions.at(action - 1)
}

/** Applies the flow to a fresh pair of records and reports what it shows and what persisted. */
function runFlow(seed: PathSeed, fault: PathFault | null): { after: Pair; reread: Pair } {
  const records: Pair = [seed.before, seed.neighbor]
  if (fault === 'lost') {
    return { after: [seed.before + seed.change, seed.neighbor], reread: [...records] }
  }
  if (fault === 'neighbor') {
    records[1] += seed.change
  } else {
    records[0] += fault === 'duplicate' ? 2 * seed.change : seed.change
  }
  return { after: [...records], reread: [...records] }
}

/**
 * Runs one flow of the lab.
 *
 * @param seed Lab definition; validated and left untouched.
 * @param action Flow number from 1 to 6, selecting `seed.actions[action - 1]`.
 * @param injection Fault for one flow, or `null` for a fully healthy lab.
 * @returns A receipt with the same shape whether or not the flow was injected.
 * @throws {TypeError | RangeError} When any input is outside its domain.
 */
export function runPath(
  seed: PathSeed,
  action: number,
  injection: PathInjection | null,
): PathReceipt {
  const checked = parseSeed(seed)
  const index = parseAction(action)
  const injected = parseInjection(injection)
  const path = pathName(checked, index)
  if (path === undefined) {
    throw new RangeError('Invalid action: no flow with that number')
  }
  const fault = injected !== null && injected.position === index ? injected.fault : null
  const { after, reread } = runFlow(checked, fault)
  return {
    system: checked.system,
    object: checked.object,
    action: index,
    path,
    before: [checked.before, checked.neighbor],
    after,
    reread,
    tick: DEADLINE_TICK,
  }
}

function readPair(value: unknown): Pair | null {
  if (!Array.isArray(value) || value.length !== 2) {
    return null
  }
  const first: unknown = value[0]
  const second: unknown = value[1]
  return isCount(first) && isCount(second) ? [first, second] : null
}

/** Reads untrusted receipt content; any missing or malformed field yields `null`. */
function readReceipt(value: unknown): PathReceipt | null {
  if (!isRecord(value)) {
    return null
  }
  const { system, object, action, path, tick } = value
  const { before: rawBefore, after: rawAfter, reread: rawReread } = value
  const before = readPair(rawBefore)
  const after = readPair(rawAfter)
  const reread = readPair(rawReread)
  if (typeof system !== 'string' || typeof object !== 'string' || typeof path !== 'string') {
    return null
  }
  if (typeof action !== 'number' || typeof tick !== 'number') {
    return null
  }
  if (before === null || after === null || reread === null) {
    return null
  }
  return { system, object, action, path, before, after, reread, tick }
}

function samePair(left: Pair, right: Pair): boolean {
  return left[0] === right[0] && left[1] === right[1]
}

function matchesIdentity(seed: PathSeed, receipt: PathReceipt): boolean {
  return (
    receipt.system === seed.system &&
    receipt.object === seed.object &&
    isActionNumber(receipt.action) &&
    receipt.path === pathName(seed, receipt.action) &&
    receipt.tick === DEADLINE_TICK &&
    samePair(receipt.before, [seed.before, seed.neighbor])
  )
}

function judgeStates(seed: PathSeed, receipt: PathReceipt): PathVerdict {
  const { before, neighbor, change } = seed
  const expected: Pair = [before + change, neighbor]
  if (samePair(receipt.after, expected) && samePair(receipt.reread, expected)) {
    return 'healthy'
  }
  const deviations: Pair[] = [
    [before, neighbor],
    [before + 2 * change, neighbor],
    [before, neighbor + change],
  ]
  const persistedDeviation = deviations.some((state) => samePair(receipt.reread, state))
  const consistentReport =
    samePair(receipt.after, receipt.reread) || samePair(receipt.after, expected)
  return persistedDeviation && consistentReport ? 'effect' : 'inconclusive'
}

/**
 * Independent oracle: derives the expected states from the seed alone and
 * never calls the simulation.
 *
 * @param seed Lab definition; invalid seeds throw as in `runPath`.
 * @param receipt Untrusted receipt content.
 * @returns `healthy` when identity, action, deadline, starting state and both
 * later reads match the additive change; `effect` when the persisted state
 * shows a recognised deviation; `inconclusive` for incomplete or mismatched proof.
 */
export function verifyPath(seed: PathSeed, receipt: unknown): PathVerdict {
  const checked = parseSeed(seed)
  const claim = readReceipt(receipt)
  if (claim === null || !matchesIdentity(checked, claim)) {
    return 'inconclusive'
  }
  return judgeStates(checked, claim)
}
