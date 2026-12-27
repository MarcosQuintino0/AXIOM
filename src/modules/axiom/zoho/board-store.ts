import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { isRecord } from '../../../contracts/record.js'
import type { Board, BoardStatus, Project, Team } from './board-model.js'
import { failure } from './link-failure.js'
import { isId } from './sprints-routes.js'

export interface BoardStore {
  /** Undefined without a configuration. Throws when the saved one cannot be trusted. */
  read(): Board | undefined
  save(board: Board): void
  clear(): void
}

function text(value: unknown, max = 300) {
  if (typeof value !== 'string' || value.length > max || /\p{Cc}/u.test(value))
    throw failure('boardRead')
  return value
}
function id(value: unknown) {
  if (!isId(value)) throw failure('boardRead')
  return value
}
function record(value: unknown) {
  if (!isRecord(value)) throw failure('boardRead')
  return value
}

/** The name of a workspace in an address. Empty means that it is not known. */
export const isWorkspace = (value: string) => /^(?:[a-z0-9][a-z0-9_-]{0,99})?$/i.test(value)

function team(value: unknown): Team {
  const { id: found, name, workspace } = record(value)
  const address = text(workspace)
  if (!isWorkspace(address)) throw failure('boardRead')
  return { id: id(found), name: text(name), workspace: address }
}
function project(value: unknown): Project {
  const { id: found, name, number } = record(value)
  if (typeof number !== 'number' || !Number.isSafeInteger(number) || number < 0)
    throw failure('boardRead')
  return { id: id(found), name: text(name), number }
}
function status(value: unknown): BoardStatus {
  const { id: found, name } = record(value)
  return { id: id(found), name: text(name) }
}
function check(value: unknown): Board {
  const saved = record(value)
  if (saved.version !== 1) throw failure('boardRead')
  const board = {
    team: team(saved.team),
    project: project(saved.project),
    prefix: text(saved.prefix, 40),
    sprint: id(saved.sprint),
    backlog: status(saved.backlog),
    active: status(saved.active),
  }
  if (board.backlog.id === board.active.id) throw failure('boardRead')
  return board
}

/** One readable file for each product, in the AXIOM folder. Tickets are never written here. */
export function boardStore(folder: string, productId: string): BoardStore {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(productId)) throw failure('boardRead')
  const path = join(folder, `zoho-board-${productId}.json`)
  return {
    read() {
      if (!existsSync(path)) return undefined
      try {
        const saved: unknown = JSON.parse(readFileSync(path, 'utf8'))
        return check(saved)
      } catch {
        throw failure('boardRead')
      }
    },
    save(board) {
      const draft = `${path}.${randomUUID()}.tmp`
      try {
        const content = JSON.stringify({ version: 1, ...check({ version: 1, ...board }) }, null, 2)
        mkdirSync(folder, { recursive: true, mode: 0o700 })
        writeFileSync(draft, content, { mode: 0o600, flag: 'wx' })
        renameSync(draft, path)
      } catch {
        rmSync(draft, { force: true })
        throw failure('boardSave')
      }
    },
    clear() {
      try {
        rmSync(path, { force: true })
      } catch {
        throw failure('boardClear')
      }
    },
  }
}
