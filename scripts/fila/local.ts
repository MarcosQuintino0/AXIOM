import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:net'
import { freemem, totalmem } from 'node:os'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { isRecord, requireThat } from '../../src/core/shared/assertions.js'
import {
  type Ask,
  ask,
  type Change,
  type Container,
  type Host,
  INSPECT_FORMAT,
  isState,
  LIMITS,
  owned,
  parseContainer,
  type Snapshot,
} from './rules.js'

type Docker = (...args: string[]) => Promise<string>
export interface Local extends Host {
  /** Largest laboratory this computer could ever hold, in MB. */
  room: number
  /** Open Docker when this request could run here. */
  prepare(ask: Ask): Promise<void>
  /** Close Docker if the queue opened it and nothing is left running. */
  tidy(): Promise<void>
}
export interface LocalOptions {
  folder: string
  ignore: string[]
  docker?: Docker
  free?: () => number
  total?: () => number
  watch?: (id: string) => void
}
interface Disk {
  state: Snapshot['state']
  beats: Snapshot['beats']
}

const run = promisify(execFile)
const docker: Docker = async (...args) =>
  (await run('docker', args, { windowsHide: true, timeout: 240_000 })).stdout

// The session of the running Docker Desktop, or null when it cannot be told that it runs.
async function desktop(command: Docker) {
  try {
    const status = await command('desktop', 'status')
    return /Status\s+running/.test(status) ? (/SessionID\s+(\S+)/.exec(status)?.[1] ?? '') : null
  } catch {
    return null
  }
}

// A listening pipe or socket is exclusive and the system frees it if the process dies.
function lockAddress(folder: string) {
  const hash = createHash('sha256').update(folder).digest('hex').slice(0, 12)
  if (process.platform === 'win32') return { path: '\\\\.\\pipe\\qa-lab-' + hash }
  if (process.platform === 'linux') return { path: '\0qa-lab-' + hash }
  return { host: '127.0.0.1', port: 20_000 + (parseInt(hash.slice(0, 4), 16) % 20_000) }
}

async function lock(folder: string) {
  const address = lockAddress(folder)
  const limit = Date.now() + 300_000
  for (;;) {
    const server = createServer()
    const taken = await new Promise<Server | null>((resolve) => {
      server.once('error', () => resolve(null))
      server.listen(address, () => resolve(server))
    })
    if (taken) return () => new Promise((resolve) => taken.close(resolve))
    if (Date.now() > limit) throw new Error('A fila deste computador está travada')
    await pause(50 + Math.random() * 100)
  }
}

function watchdog(id: string) {
  const cli = fileURLToPath(new URL('./cli.ts', import.meta.url))
  spawn(process.execPath, ['--import', 'tsx', cli, 'vigiar', id], {
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  }).unref()
}

async function running(command: Docker): Promise<Container[] | null> {
  try {
    const ids = (await command('ps', '-q')).split(/\s+/).filter(Boolean)
    if (!ids.length) return []
    const lines = await command('inspect', '--format', INSPECT_FORMAT, ...ids)
    return lines.split(/\r?\n/).filter(Boolean).map(parseContainer)
  } catch {
    return null
  }
}

async function stop(command: Docker, project: string) {
  if (!owned(project)) return
  const filter = 'label=com.docker.compose.project=' + project
  const ids = (await command('ps', '-q', '--filter', filter)).split(/\s+/).filter(Boolean)
  if (ids.length) await command('stop', ...ids)
}

function isDisk(value: unknown): value is Disk {
  return isRecord(value) && isState(value.state) && isRecord(value.beats)
}

function read(file: string): Disk {
  if (!existsSync(file)) return { state: { active: [], waiting: [] }, beats: {} }
  const disk: unknown = JSON.parse(readFileSync(file, 'utf8'))
  requireThat(isDisk(disk), 'A fila deste computador está ilegível: ' + file)
  return disk
}

/** Files of the queue of this computer and the lock that protects them. */
function ledger(folder: string) {
  const file = join(folder, 'fila-pc.json')
  return {
    load: () => read(file),
    save(disk: Disk) {
      writeFileSync(file + '.tmp', JSON.stringify(disk))
      renameSync(file + '.tmp', file)
    },
    async exclusive<Result>(work: () => Promise<Result>) {
      mkdirSync(folder, { recursive: true })
      const unlock = await lock(folder)
      try {
        return await work()
      } finally {
        await unlock()
      }
    },
  }
}

// Open Docker only for the request that would get the slot once it is open.
async function open(
  command: Docker,
  disk: Disk,
  wanted: Ask,
  { free, ignore }: { free: number; ignore: string[] },
) {
  const snapshot = { ...disk, now: Math.floor(Date.now() / 1000), free, containers: [] }
  const later = { ...snapshot, free: free - LIMITS.dockerCost }
  const turn = ask(later, wanted, { label: 'pc', ignore })
  if (!turn.result.lease || (await running(command))) return null
  if ((await desktop(command)) !== null) return null
  await command('desktop', 'start')
  return desktop(command)
}

// Close only the very Docker the queue opened, with nothing running. In doubt, leave it.
async function close(command: Docker, disk: Disk) {
  const { openedDocker, active } = disk.state
  if (!openedDocker || active.length) return false
  const containers = await running(command)
  if (containers?.length !== 0 || (await desktop(command)) !== openedDocker) return false
  await command('desktop', 'stop')
  return true
}

/** The queue of this computer, where only one process decides at a time. */
export function localHost(options: LocalOptions): Local {
  const command = options.docker ?? docker
  const free = options.free ?? (() => Math.floor(freemem() / 1024 / 1024))
  const total = options.total ?? (() => Math.floor(totalmem() / 1024 / 1024))
  const watch = options.watch ?? watchdog
  const { load, save, exclusive } = ledger(options.folder)

  async function commit(disk: Disk, change: Change) {
    // Stop first: if it fails, the slot stays recorded and someone tries again.
    for (const project of change.stop ?? []) await stop(command, project)
    for (const id of change.drop ?? []) delete disk.beats[id]
    save({ state: change.state, beats: { ...disk.beats, ...change.beats } })
    for (const lease of change.watch ?? []) watch(lease.id)
  }

  return {
    label: 'pc',
    name: 'pc',
    ignore: options.ignore,
    room: Math.min(LIMITS.pcMemory, total() - LIMITS.pcReserve),
    transact: (apply) =>
      exclusive(async () => {
        const disk = load()
        const containers = await running(command)
        const decision = apply({
          ...disk,
          now: Math.floor(Date.now() / 1000),
          free: free(),
          containers: containers ?? [],
          closed: !containers,
        })
        // Docker found closed: whoever opens it next, it was not the queue.
        if (decision.change && !containers) delete decision.change.state.openedDocker
        if (decision.change) await commit(disk, decision.change)
        return decision.result
      }),
    prepare: (wanted) =>
      exclusive(async () => {
        const disk = load()
        const room = { free: free(), ignore: options.ignore }
        const opened = await open(command, disk, wanted, room)
        if (opened) save({ ...disk, state: { ...disk.state, openedDocker: opened } })
      }),
    tidy: () =>
      exclusive(async () => {
        const disk = load()
        if (!(await close(command, disk))) return
        delete disk.state.openedDocker
        save(disk)
      }),
  }
}
