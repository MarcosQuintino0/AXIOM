import { randomUUID } from 'node:crypto'
import { linkSync, lstatSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

import { checkOutput } from '../persistence/artifacts.js'
import { read } from '../persistence/json.js'
import { hasErrorCode, isRecord, requireThat } from '../shared/assertions.js'

interface LockOwner {
  pid: number
  token?: string
}

const lockWaitMs = 1500

function isLockOwner(value: unknown): value is LockOwner {
  if (!isRecord(value)) return false
  const { pid, token } = value
  return (
    typeof pid === 'number' &&
    Number.isSafeInteger(pid) &&
    pid > 0 &&
    pid <= 0x7fffffff &&
    (token === undefined || (typeof token === 'string' && token.length > 0))
  )
}

function readLockOwner(lock: string): LockOwner | undefined {
  try {
    const stat = lstatSync(lock, { throwIfNoEntry: false })
    if (!stat) return undefined
    // The claim briefly has two hard links during publication.
    requireThat(stat.isFile(), 'Session lock must be a regular file')
    const owner = read<unknown>(lock)
    requireThat(isLockOwner(owner), 'Invalid session lock owner')
    return owner
  } catch (error) {
    if (!hasErrorCode(error, 'ENOENT')) throw error
    return undefined
  }
}

function ownerGone(owner: LockOwner): boolean {
  try {
    process.kill(owner.pid, 0)
    return false
  } catch (error) {
    return hasErrorCode(error, 'ESRCH')
  }
}

async function recoverLock(dir: string, lock: string, orphan: LockOwner): Promise<void> {
  const { DatabaseSync } = await import('node:sqlite')
  const guard = join(dir, 'recovery.sqlite')
  checkOutput(guard)
  const db = new DatabaseSync(guard)
  try {
    // The OS releases this recovery guard even if a cleaner exits unexpectedly.
    db.exec('PRAGMA busy_timeout = ' + lockWaitMs)
    db.exec('BEGIN EXCLUSIVE')
    const current = readLockOwner(lock)
    if (current && current.pid === orphan.pid && current.token === orphan.token) unlinkSync(lock)
  } finally {
    db.close()
  }
}

async function publishClaim(claim: string, lock: string, wait: boolean): Promise<void> {
  const deadline = performance.now() + lockWaitMs
  for (let pause = 5; ; pause = Math.min(pause * 2, 50)) {
    try {
      linkSync(claim, lock)
      return
    } catch (error) {
      const remaining = deadline - performance.now()
      if (!wait || !hasErrorCode(error, 'EEXIST') || remaining <= 0) throw error
      await delay(Math.min(remaining, pause))
      if (performance.now() >= deadline) throw error
    }
  }
}

/** Serialize a session action. Only lock acquisition may be retried, and only when requested. */
export async function withSessionLock<T>(
  dir: string,
  wait: boolean,
  action: () => T | Promise<T>,
): Promise<T> {
  const lock = join(dir, 'lock')
  const owner = readLockOwner(lock)
  if (owner && ownerGone(owner)) await recoverLock(dir, lock, owner)

  // A token identifies the exact claim, including when the OS reuses a PID.
  const token = randomUUID()
  const claim = lock + '.' + token
  writeFileSync(claim, JSON.stringify({ pid: process.pid, token }), { flag: 'wx' })
  let acquired = false
  try {
    await publishClaim(claim, lock, wait)
    acquired = true
    unlinkSync(claim)
    return await action()
  } finally {
    unlinkSync(acquired ? lock : claim)
  }
}
