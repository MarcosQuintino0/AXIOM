import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  unlinkSync,
  linkSync,
  renameSync,
  appendFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
export const now = () => new Date().toISOString()
export const digest = (data) => createHash('sha256').update(data).digest('hex')
export const read = (p) => JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, ''))
export function save(file, data) {
  const tmp = file + '.' + randomUUID()
  writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 })
  renameSync(tmp, file)
}
export function requireThat(condition, message) {
  if (!condition) throw Error(message)
}
export async function withRun(root, command, action) {
  const dir = join(root, '.qa'),
    file = join(dir, 'state.json'),
    lock = join(dir, 'lock')
  mkdirSync(dir, { recursive: true })
  if (existsSync(lock)) {
    const { pid } = read(lock)
    try {
      process.kill(pid, 0)
    } catch (e) {
      if (e.code === 'ESRCH') unlinkSync(lock)
    }
  }
  // Publish the entire PID atomically so a crash cannot leave an empty lock.
  const claim=lock+'.'+randomUUID()
  writeFileSync(claim, JSON.stringify({ pid: process.pid }), { flag: 'wx' })
  try { linkSync(claim,lock) } finally { unlinkSync(claim) }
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
