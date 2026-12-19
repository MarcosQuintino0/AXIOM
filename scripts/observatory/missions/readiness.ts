/**
 * Environment readiness before mission campaigns. Deterministic checks run first, without any model
 * call, and block only the combination they affect. Native readiness then requires the isolated
 * client to read a receipt holding a marker omitted from the client prompt. This is not the per-step
 * preflight of an investigation.
 */
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, normalize, relative, resolve } from 'node:path'

import { isRecord } from '../../../src/contracts/record.js'
import {
  funded,
  guardedProbe,
  type GuardOptions,
  readGuard,
  type ReadinessContext,
  recordFailure,
} from './readiness-checkpoint.js'

/** Package pins chosen by the operator; nothing here is taken from the client's own answers. */
interface ProfilePin {
  /** Folder the client reads, holding `perfil.json`, `skills/` and `docs/`. */
  dir: string
  /** Skill that must be installed at `skills/<skill>/SKILL.md` and listed in the manifest. */
  skill: string
  /** SHA-256 of the exact `perfil.json` bytes. */
  manifestSha256: string
  /** Expected `source.digest`, which fixes the packaged version. */
  sourceDigest: string
}

/** One client configuration to make ready. */
export interface Combination {
  context: ReadinessContext
  /** Absolute path of the client executable; only its presence is checked, never run. */
  executable: string
  /** Files that must exist, such as installed dependency manifests. */
  dependencies: string[]
  profile: ProfilePin
  /** Estimated cost of the native probe in the budget currency. */
  probeCost: number
}

/** What the probe callback receives: a path only, never the marker. */
interface Challenge {
  receipt: string
}

/** Everything the check needs; external effects arrive only through the callbacks. */
export interface ReadinessPlan {
  combinations: Combination[]
  /** Synthetic file that must be readable with the given SHA-256. */
  syntheticFile: { path: string; sha256: string }
  /** QA area that must be writable, or `null` when the campaign writes nothing. */
  qaArea: string | null
  /** Checkpoint folder of the failure guard. */
  guardRoot: string
  /** Operator evidence that a recorded failure was corrected; each value releases one attempt. */
  recovery?: (context: ReadinessContext) => string | null
  /** Remaining budget, from the operator's ledger. */
  balance: () => Promise<number>
  /** Atomically debit the shared ledger before starting any client, under its context lock. */
  reserve: (combination: Combination) => Promise<boolean>
  /** Independent check against the client's tool events, not an assertion from the model. */
  verify: (combination: Combination, marker: string) => Promise<boolean>
  /** Health of the local laboratory. */
  lab: () => Promise<boolean>
  /**
   * One authorized low-cost query in the isolated client asking it to read the receipt. Must
   * return the client's own transcript; readiness is proven only if it contains the marker.
   */
  probe: (
    combination: Combination,
    challenge: Challenge,
  ) => Promise<{ transcript: string; querySucceeded: boolean }>
}

interface Check {
  name: string
  ok: boolean
  detail: string
}

type Status = 'ready-native' | 'blocked' | 'cancelled' | 'busy'

/** Verdict for one combination. */
interface CombinationResult {
  context: ReadinessContext
  status: Status
  checks: Check[]
  reason: string | null
}

const sha256 = (data: Buffer | string) => createHash('sha256').update(data).digest('hex')
const pass = (name: string, detail = 'ok'): Check => ({ name, ok: true, detail })
const failed = (name: string, detail: string): Check => ({ name, ok: false, detail })

function attempt(name: string, body: () => string | null): Check {
  try {
    const problem = body()
    return problem ? failed(name, problem) : pass(name)
  } catch (error) {
    return failed(name, `${name}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

function inside(base: string, target: string): boolean {
  const path = relative(base, target)
  return path !== '' && !path.startsWith('..') && !isAbsolute(path)
}

const LINK = /\]\(([^)\s]+)(?:\s+"[^"]*")?\)/gu
const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|#)/iu

function brokenLinks(dir: string, file: string, text: string): string[] {
  const broken: string[] = []
  for (const match of text.matchAll(LINK)) {
    const target = match[1] ?? ''
    if (EXTERNAL.test(target)) continue
    const path = resolve(dirname(file), decodeURIComponent(target.split('#')[0] ?? ''))
    if (!inside(dir, path) || !exists(path)) broken.push(`${relative(dir, file)} -> ${target}`)
  }
  return broken
}

function exists(path: string): boolean {
  try {
    statSync(path)
    return true
  } catch {
    return false
  }
}

interface Entry {
  path: string
  sha256: string
  bytes: number
}

function entries(manifest: Record<string, unknown>): Entry[] {
  const files = manifest['files']
  if (!Array.isArray(files) || files.length === 0) throw new Error('package lists no files')
  return files.map((item: unknown) => {
    if (!isRecord(item) || typeof item['path'] !== 'string' || typeof item['sha256'] !== 'string')
      throw new Error('package manifest has a malformed file entry')
    return { path: item['path'], sha256: item['sha256'], bytes: Number(item['bytes']) }
  })
}

function fileProblems(dir: string, entry: Entry): string[] {
  const path = resolve(dir, normalize(entry.path))
  if (!inside(dir, path)) return [`package path escapes the folder: ${entry.path}`]
  if (!exists(path)) return [`package file missing: ${entry.path}`]
  const data = readFileSync(path)
  if (sha256(data) !== entry.sha256 || data.length !== entry.bytes)
    return [`package hash mismatch: ${entry.path}`]
  return entry.path.endsWith('.md') ? brokenLinks(dir, path, data.toString('utf8')) : []
}

/** Problems with the installed package; the operator's pins are the only source of truth. */
function profileProblems(pin: ProfilePin): string | null {
  const dir = resolve(pin.dir)
  const raw = readFileSync(join(dir, 'perfil.json'))
  if (sha256(raw) !== pin.manifestSha256) return 'package manifest differs from the pinned hash'
  const manifest: unknown = JSON.parse(raw.toString('utf8'))
  const source = isRecord(manifest) ? manifest['source'] : null
  if (!isRecord(manifest) || manifest['profile'] !== 'uso' || !isRecord(source))
    return 'package manifest is malformed'
  if (source['digest'] !== pin.sourceDigest)
    return 'package version differs from the pinned source digest'
  const skills = manifest['skills']
  if (!Array.isArray(skills) || !skills.includes(pin.skill))
    return `package manifest lacks skill ${pin.skill}`
  const list = entries(manifest)
  const skillFile = `skills/${pin.skill}/SKILL.md`
  if (!list.some((entry) => entry.path === skillFile)) return `package does not list ${skillFile}`
  const problems = list.flatMap((entry) => fileProblems(dir, entry))
  return problems.length ? `package broken: ${problems.slice(0, 5).join('; ')}` : null
}

function combinationChecks(combination: Combination): Check[] {
  return [
    attempt('executable', () =>
      statSync(combination.executable).isFile()
        ? null
        : `executor unavailable: ${combination.executable}`,
    ),
    attempt('dependencies', () => {
      const absent = combination.dependencies.filter((path) => !exists(path))
      return absent.length ? `missing dependency: ${absent.join(', ')}` : null
    }),
    attempt('package', () => profileProblems(combination.profile)),
  ]
}

function writable(area: string): string | null {
  const probe = join(area, `.readiness-${randomBytes(8).toString('hex')}`)
  writeFileSync(probe, 'qa', { flag: 'wx' })
  rmSync(probe)
  return null
}

async function sharedChecks(plan: ReadinessPlan): Promise<Check[]> {
  const checks = [
    attempt('synthetic file', () =>
      sha256(readFileSync(plan.syntheticFile.path)) === plan.syntheticFile.sha256
        ? null
        : 'synthetic file hash mismatch',
    ),
    plan.qaArea === null
      ? pass('qa area', 'not required')
      : attempt('qa area', () => writable(plan.qaArea ?? '')),
  ]
  let healthy: boolean
  try {
    healthy = await plan.lab()
  } catch {
    healthy = false
  }
  checks.push(healthy ? pass('lab') : failed('lab', 'lab unhealthy'))
  return checks
}

function result(
  combination: Combination,
  status: Status,
  checks: Check[],
  reason: string | null,
): CombinationResult {
  return { context: combination.context, status, checks, reason }
}

/** Recovery evidence: checks that now pass after a failed check, or the operator's statement. */
function evidenceFor(plan: ReadinessPlan, combination: Combination): string | null {
  const failure = readGuard(plan.guardRoot, combination.context).failure
  if (failure?.stage.startsWith('check:')) return `checks-pass:${failure.at}`
  return plan.recovery?.(combination.context) ?? null
}

function guardOptions(plan: ReadinessPlan): GuardOptions {
  return { root: plan.guardRoot }
}

/** Write a receipt with a fresh marker; only its path ever reaches the probe callback. */
function writeReceipt(plan: ReadinessPlan): { folder: string; receipt: string; marker: string } {
  mkdirSync(plan.guardRoot, { recursive: true })
  const marker = randomBytes(18).toString('base64url')
  const folder = mkdtempSync(
    join(plan.qaArea ?? dirname(resolve(plan.syntheticFile.path)), 'receipt-'),
  )
  const receipt = join(folder, 'recibo.txt')
  writeFileSync(receipt, `Recibo de prontidão\ncódigo: ${marker}\n`, { flag: 'wx' })
  return { folder, receipt, marker }
}

async function nativeProbe(
  plan: ReadinessPlan,
  combination: Combination,
  checks: Check[],
  balance: number,
): Promise<CombinationResult> {
  const { folder, receipt, marker } = writeReceipt(plan)
  try {
    const outcome = await guardedProbe(guardOptions(plan), combination.context, {
      stage: 'probe:native-read',
      evidence: evidenceFor(plan, combination),
      balance,
      cost: combination.probeCost,
      reserve: () => plan.reserve(combination),
      run: async () => {
        const answer = await plan.probe(combination, { receipt })
        if (answer.querySucceeded !== true || !answer.transcript.includes(marker))
          throw new Error('unproven read or query')
        if ((await plan.verify(combination, marker)) !== true)
          throw new Error('unproven client events')
      },
    })
    if (outcome.status === 'passed')
      return result(combination, 'ready-native', [...checks, pass('native read')], null)
    if (outcome.status === 'failed') {
      const { category, detail } = outcome.failure
      return result(combination, 'blocked', checks, `${category}: ${detail}`)
    }
    if (outcome.status === 'busy')
      return result(combination, 'busy', checks, 'probe already running')
    return result(combination, 'cancelled', checks, outcome.reason)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

/** Persist a failed per-combination check, without masking an earlier probe failure. */
async function recordCheck(
  plan: ReadinessPlan,
  combination: Combination,
  check: Check,
): Promise<void> {
  await recordFailure(guardOptions(plan), combination.context, `check:${check.name}`, check.detail)
}

/**
 * Check every combination. Shared failures (synthetic file, QA area, lab) block all of them;
 * per-combination failures and insufficient budget block only the affected one. The model is
 * called only for combinations whose deterministic checks all pass, and a combination is ready
 * only after the client proves it read the receipt.
 */
export async function checkReadiness(plan: ReadinessPlan): Promise<CombinationResult[]> {
  const shared = await sharedChecks(plan)
  let remaining = await Promise.resolve()
    .then(() => plan.balance())
    .catch(() => Number.NaN)
  const results: CombinationResult[] = []
  for (const combination of plan.combinations) {
    const scoped = {
      ...plan,
      reserve: async (item: Combination) => {
        const reserved = await plan.reserve(item)
        if (reserved === true) remaining -= item.probeCost
        return reserved
      },
    }
    try {
      results.push(await evaluate(scoped, combination, shared, remaining))
    } catch (error) {
      const fault = failed(
        'readiness',
        error instanceof Error ? error.message : 'Local readiness failure',
      )
      results.push(result(combination, 'blocked', [...shared, fault], fault.detail))
    }
  }
  return results
}

async function evaluate(
  plan: ReadinessPlan,
  combination: Combination,
  shared: Check[],
  remaining: number,
): Promise<CombinationResult> {
  const own = combinationChecks(combination)
  const budget = funded(remaining, combination.probeCost)
    ? pass('budget')
    : failed('budget', 'budget insufficient for the probe')
  const checks = [...shared, ...own, budget]
  const ownFailure = own.find((check) => !check.ok)
  if (ownFailure) await recordCheck(plan, combination, ownFailure)
  const blocker = ownFailure ?? checks.find((check) => !check.ok)
  return blocker
    ? result(combination, 'blocked', checks, blocker.detail)
    : nativeProbe(plan, combination, checks, remaining)
}
