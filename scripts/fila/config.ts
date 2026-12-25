import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

import { isRecord, requireThat } from '../../src/core/shared/assertions.js'
import { dataHome } from '../../src/core/shared/data-home.js'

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
  return process.env.QA_LAB_HOME || dataHome()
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

/**
 * The server keeps its queue in this user's folder. The queue of "this computer" run there would
 * not know those slots and would stop their laboratories as leftovers.
 */
export function refuseOnServer(config: Config) {
  const folders = ['laboratorio/fila', config.server?.folder ?? 'laboratorio/fila']
  requireThat(
    !folders.some((folder) => existsSync(resolve(homedir(), folder, 'lock'))),
    'Esta máquina é o servidor da fila. Rode npm run lab no seu computador, não aqui.',
  )
}
