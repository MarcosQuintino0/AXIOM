import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { isRecord } from '../../../contracts/record.js'
import { digest } from '../../../core/shared/hash.js'
import { decode, readBytes, safeEntry } from './files.js'
import { STATE_DIR } from './release.js'

const APPROVAL = STATE_DIR + '/approval.json'
const EVIDENCE = STATE_DIR + '/checks.tap'
const CHECK = /^ok (\d+) - (lint|report|schema|extensions|runner): \S.*$/u
const BAD_RESULT = /^\s*(?:not ok\b|Bail out!)|^\s+ok\b|^ok .*#\s*(?:skip|todo)\b/iu
const MAX_EVIDENCE = 2 * 1024 * 1024

export type Check = 'lint' | 'report' | 'schema' | 'extensions' | 'runner'

interface Requirement {
  reference: { id: string }
  requiredChecks: Check[]
  runnerRequired: boolean
}

/** Report where the operator must save the review and its original TAP output. */
export function approvalPaths(copy: string) {
  return { approval: join(copy, APPROVAL), evidence: join(copy, EVIDENCE) }
}

/** Read bounded regular files kept together with the rehearsal state. */
export function proofBytes(copy: string, path: string, limit: number) {
  const metadata = safeEntry(copy, path)
  if (!metadata) return null
  if (!metadata.isFile() || metadata.nlink !== 1 || metadata.size > limit)
    throw new Error('Invalid rehearsal evidence file: ' + path)
  return readBytes(copy, path)
}

function checkName(value: string | undefined): value is Check {
  return (
    value === 'lint' ||
    value === 'report' ||
    value === 'schema' ||
    value === 'extensions' ||
    value === 'runner'
  )
}

function tapChecks(lines: string[]) {
  const checks = new Set<Check>()
  let count = 0
  for (const line of lines) {
    if (BAD_RESULT.test(line))
      throw new Error('A project check failed, was skipped or has nested TAP results')
    if (!line.startsWith('ok ')) continue
    const match = CHECK.exec(line)
    if (!match || Number(match[1]) !== ++count || !checkName(match[2]))
      throw new Error('Expected sequential named project checks in TAP output')
    checks.add(match[2])
  }
  return { checks, count }
}

function verifyTotals(lines: string[], count: number) {
  const plan = lines.filter((line) => /^\d+\.\.\d/u.test(line))
  if (!count || !isDeepStrictEqual(plan, ['1..' + count]))
    throw new Error('Missing or inconsistent TAP test plan')
  const expected = { tests: count, pass: count, fail: 0, cancelled: 0, skipped: 0, todo: 0 }
  for (const [name, total] of Object.entries(expected)) {
    const prefix = '# ' + name + ' '
    const reported = lines.filter((line) => line.startsWith(prefix))
    if (reported.length && !isDeepStrictEqual(reported, [prefix + total]))
      throw new Error('Inconsistent TAP total for ' + name)
  }
}

function verifyTap(bytes: Buffer, id: string) {
  const [version, ...lines] = bytes.toString().split(/\r?\n/u)
  if (version !== 'TAP version 13' || !lines.includes('# qa-rehearsal ' + id))
    throw new Error('Expected TAP 13 evidence tied to this rehearsal')
  const { checks, count } = tapChecks(lines)
  verifyTotals(lines, count)
  return checks
}

function verifyEvidence(copy: string, value: unknown, id: string) {
  if (
    !isRecord(value) ||
    typeof value.command !== 'string' ||
    !value.command.trim() ||
    value.exitCode !== 0
  )
    throw new Error('Record the command and successful exit code of the project checks')
  const bytes = proofBytes(copy, EVIDENCE, MAX_EVIDENCE)
  if (!bytes || digest(bytes) !== value.sha256)
    throw new Error('Missing TAP evidence or its SHA-256 differs from the approval')
  return verifyTap(bytes, id)
}

function verifyRunner(value: unknown, checks: Set<Check>, required: boolean) {
  if (!isRecord(value)) throw new Error('Record the runner status in the rehearsal approval')
  if (value.status === 'passed' && checks.has('runner')) return { status: 'passed' } as const
  if (
    !required &&
    value.status === 'pending' &&
    typeof value.reason === 'string' &&
    value.reason.trim() &&
    !checks.has('runner')
  )
    return { status: 'pending', reason: value.reason.trim() } as const
  throw new Error('Missing runner evidence or permitted reason for not running the adopted suite')
}

/** Verify the copy-bound approval against successful local TAP checks without running its command. */
export function verifyApproval(copy: string, requirement: Requirement) {
  const bytes = proofBytes(copy, APPROVAL, 64 * 1024)
  if (!bytes) throw new Error('Missing rehearsal approval; see ' + approvalPaths(copy).approval)
  const value = decode(bytes)
  if (
    !isRecord(value) ||
    value.schema !== 1 ||
    !isDeepStrictEqual(value.reference, requirement.reference)
  )
    throw new Error('Rehearsal approval belongs to a different plan or copy')
  const checks = verifyEvidence(copy, value.evidence, requirement.reference.id)
  const missing = requirement.requiredChecks.filter((check) => !checks.has(check))
  if (missing.length) throw new Error('Missing successful project checks: ' + missing.join(', '))
  return {
    verifiedChecks: [...checks],
    runner: verifyRunner(value.runner, checks, requirement.runnerRequired),
  }
}
