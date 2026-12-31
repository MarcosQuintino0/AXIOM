import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

import { isRecord, requireThat } from '../../src/core/shared/assertions.js'
import { dataHome } from '../../src/core/shared/data-home.js'
import { type Limits, SERVER_LIMITS } from './rules.js'

export interface ServerConfig {
  name: string
  ssh: string
  docker: string
  folder: string
  ignore: string[]
  limits: Limits
}
export interface Config {
  /** In order of preference: the first one with room gets the laboratory. */
  servers: ServerConfig[]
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

function amount(value: unknown, fallback: number, field: string) {
  if (value === undefined || value === null) return fallback
  requireThat(
    typeof value === 'number' && Number.isFinite(value) && value > 0,
    'laboratorio.json: "' + field + '" deve ser um número maior que zero',
  )
  return value
}

function limits(value: Record<string, unknown>): Limits {
  const { slots, memory, reserve, cpus } = SERVER_LIMITS
  const found = {
    slots: amount(value.vagas, slots, 'vagas'),
    memory: amount(value.memoria, memory, 'memoria'),
    reserve: amount(value.reserva, reserve, 'reserva'),
    cpus: amount(value.processadores, cpus, 'processadores'),
  }
  requireThat(Number.isInteger(found.slots), 'laboratorio.json: "vagas" deve ser um número inteiro')
  return found
}

function server(value: unknown, index: number): ServerConfig {
  requireThat(isRecord(value), 'laboratorio.json: cada servidor deve ser um objeto')
  return {
    name: word(value.nome, index ? `servidor-${index + 1}` : 'servidor', 'nome'),
    ssh: word(value.ssh, '', 'ssh'),
    docker: word(value.docker, 'docker', 'docker'),
    folder: word(value.pasta, 'laboratorio/fila', 'pasta'),
    ignore: names(value.ignorar),
    limits: limits(value),
  }
}

const fields = 'nome ssh docker pasta ignorar vagas memoria reserva processadores'.split(' ')

// A misspelled limit would silently leave the machine without it. The first format always ignored
// what it did not know, so only the list is checked.
function refuseUnknown(servers: unknown[]) {
  const strange = servers
    .flatMap((value) => (isRecord(value) ? Object.keys(value) : []))
    .filter((field) => !fields.includes(field))
  requireThat(
    !strange.length,
    `laboratorio.json: campo desconhecido em um servidor: ${strange.join(', ')}. Use ${fields.join(', ')}`,
  )
}

// `servidor` is the first format, with a single machine. `servidores` wins when both are there,
// so an older checkout keeps reading the same file.
function servers(data: Record<string, unknown>) {
  const { servidores, servidor } = data
  const first = isRecord(servidor) ? [servidor] : []
  const list: unknown = servidores ?? first
  requireThat(Array.isArray(list), 'laboratorio.json: "servidores" deve ser uma lista')
  if (list !== first) refuseUnknown(list)
  const found = list.map(server)
  for (const field of ['name', 'ssh'] as const)
    requireThat(
      new Set(found.map((item) => item[field])).size === found.length,
      'laboratorio.json: há dois servidores com o mesmo ' + (field === 'ssh' ? '"ssh"' : 'nome'),
    )
  requireThat(!found.some((item) => item.name === 'pc'), 'laboratorio.json: "pc" é este computador')
  return found
}

/** Read `laboratorio.json`. Without it the queue only uses this computer. */
export function loadConfig(path = join(labHome(), 'laboratorio.json')): Config {
  if (!existsSync(path)) return { servers: [], pcIgnore: [] }
  const data: unknown = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
  requireThat(isRecord(data), 'laboratorio.json: esperado um objeto')
  const pc = isRecord(data.pc) ? data.pc : {}
  return { servers: servers(data), pcIgnore: names(pc.ignorar) }
}

/**
 * The server keeps its queue in this user's folder. The queue of "this computer" run there would
 * not know those slots and would stop their laboratories as leftovers.
 */
export function refuseOnServer(config: Config) {
  const folders = ['laboratorio/fila', ...config.servers.map((server) => server.folder)]
  requireThat(
    !folders.some((folder) => existsSync(resolve(homedir(), folder, 'lock'))),
    'Esta máquina é o servidor da fila. Rode npm run lab no seu computador, não aqui.',
  )
}
