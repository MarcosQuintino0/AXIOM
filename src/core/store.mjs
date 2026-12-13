import {
  existsSync,
  lstatSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  unlinkSync,
  linkSync,
  renameSync,
  appendFileSync,
} from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
export const now = () => new Date().toISOString()
export const digest = (data) => createHash('sha256').update(data).digest('hex')
export const read = (p) => JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, ''))
export function checkOutput(path, directory = false) {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  requireThat(!stat || (directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1),
    'Saída de QA inválida. Use arquivos e pastas próprios, sem links.')
}
export function writeArtifact(file, text) {
  checkOutput(file)
  const tmp = file + '.' + randomUUID()
  writeFileSync(tmp, text, { mode: 0o600, flag: 'wx' })
  renameSync(tmp, file)
}
export function save(file, data) {
  writeArtifact(file, JSON.stringify(data, null, 2) + '\n')
}
export function requireThat(condition, message) {
  if (!condition) throw Error(message)
}

function lockOwner(lock) {
  try {
    return read(lock)
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
}

function ownerGone(owner) {
  try {
    process.kill(owner.pid, 0)
    return false
  } catch (e) {
    return e.code === 'ESRCH'
  }
}

async function recoverLock(dir, lock, orphan) {
  // Serialize only recovery. The OS releases this guard even if a cleaner dies.
  // Once an owner is known dead, only a cleaner can release its exact claim.
  const { DatabaseSync } = await import('node:sqlite')
  const guard = join(dir, 'recovery.sqlite')
  checkOutput(guard)
  const db = new DatabaseSync(guard)
  try {
    db.exec('PRAGMA busy_timeout = 1500')
    db.exec('BEGIN EXCLUSIVE')
    const current = lockOwner(lock)
    if (current && current.pid === orphan.pid && current.token === orphan.token) unlinkSync(lock)
  } finally {
    db.close()
  }
}

export async function withRun(root, command, action) {
  const dir = join(root, '.qa'),
    file = join(dir, 'state.json'),
    lock = join(dir, 'lock')
  checkOutput(dir, true)
  mkdirSync(dir, { recursive: true })
  checkOutput(file)
  checkOutput(join(dir, 'attempts.jsonl'))
  const owner = existsSync(lock) && lockOwner(lock)
  if (owner && ownerGone(owner)) await recoverLock(dir, lock, owner)
  // Publish a unique claim atomically, including when the OS reuses a PID.
  const token = randomUUID()
  const claim = lock + '.' + token
  writeFileSync(claim, JSON.stringify({ pid: process.pid, token }), { flag: 'wx' })
  try {
    // Reads still update the ledger. Wait only for their turn, never retry an action.
    const deadline = performance.now() + 1500
    for (let pause = 5; ; pause = Math.min(pause * 2, 50)) {
      try {
        linkSync(claim, lock)
        break
      } catch (e) {
        const remaining = deadline - performance.now()
        if (command !== 'read' || e.code !== 'EEXIST' || remaining <= 0) throw e
        await delay(Math.min(remaining, pause))
        if (performance.now() >= deadline) throw e
      }
    }
  } finally { unlinkSync(claim) }
  const begin = Date.now()
  let state, err
  try {
    const mission = read(join(root, 'mission.json'))
    const hash = digest(JSON.stringify(mission))
    state = existsSync(file)
      ? read(file)
      : {
          schema: 1,
          id: randomUUID(),
          missionHash: hash,
          opened: now(),
          runs: [],
          events: [],
          hypotheses: [],
          contextCalls: 0,
        }
    requireThat(
      state.missionHash === hash,
      'Missão mudou. Abra uma pasta nova para preservar a rastreabilidade.',
    )
    const result = await action({ state, dir, mission, root, flush: () => save(file, state) })
    return result
  } catch (e) {
    err = e.message
    throw e
  } finally {
    try {
      const entry = { at: now(), command, elapsedMs: Date.now() - begin, status: err ? 'error' : 'ok' }
      if (state) {
        state.events.push(entry)
        save(file, state)
      }
      appendFileSync(join(dir, 'attempts.jsonl'), JSON.stringify(entry) + '\n')
    } finally {
      unlinkSync(lock)
    }
  }
}
