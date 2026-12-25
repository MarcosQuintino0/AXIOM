import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { isRecord, requireThat } from '../../src/core/shared/assertions.js'

export interface ServerConfig {
  ssh: string
  docker: string
  folder: string
  ignore: string[]
}
export interface Config {
  server: ServerConfig | null
  pcIgnore: string[]
}

/** Folder of the private configuration and of the queue of this computer. */
export function labHome() {
  return process.env.QA_LAB_HOME || join(homedir(), '.qa-intelligence')
}

function names(value: unknown) {
  if (value === undefined) return []
  requireThat(
    Array.isArray(value) && value.every((item) => typeof item === 'string'),
    'laboratorio.json: "ignorar" deve ser uma lista de nomes',
  )
  return value
}

// These values reach a remote shell, so only plain words are accepted.
function word(value: unknown, fallback: string, field: string) {
  const text = value ?? fallback
  requireThat(
    typeof text === 'string' && /^[\w@.][\w@./ -]*$/.test(text),
    'laboratorio.json: valor inválido em "' + field + '"',
  )
  return text
}

function server(value: unknown): ServerConfig | null {
  if (!isRecord(value)) return null
  return {
    ssh: word(value.ssh, '', 'ssh'),
    docker: word(value.docker, 'docker', 'docker'),
    folder: word(value.pasta, 'laboratorio/fila', 'pasta'),
    ignore: names(value.ignorar),
  }
}

/** Read `laboratorio.json`. Without it the queue only uses this computer. */
export function loadConfig(path = join(labHome(), 'laboratorio.json')): Config {
  if (!existsSync(path)) return { server: null, pcIgnore: [] }
  const data: unknown = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
  requireThat(isRecord(data), 'laboratorio.json: esperado um objeto')
  const pc = isRecord(data.pc) ? data.pc : {}
  return { server: server(data.servidor), pcIgnore: names(pc.ignorar) }
}
