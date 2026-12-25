import { choices, typedBy } from './fields.js'
import { type ReadShape, readShape } from './reads.js'
import type { Call, Field, Recording } from './recording.js'

// Whole path segments only: a domain list such as /sessions must still be sabotaged.
const AUTH =
  /(?:^|\/)(?:login|logon|logout|signin|sign-in|authenticate|auth|session|oauth2?|token|entrar|j_security_check)(?:\.\w+)?(?:\/|$)/i
const PASSWORD = /senha|password|passwd|\bpwd\b/i
const REMEMBER = /remember|lembrar|manter|keep/i
const LOCAL = /^(?:localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/

interface Target {
  origem: string
  metodo: string
  caminho: string
}

/** Payload that the suite mechanism applies to one test. */
interface Payload {
  tipo: string
  alvos: Target[]
  campo?: string
  opcoes?: string[]
  gravadas?: {
    status: number
    cabecalhos: Record<string, string>
    corpo: string
    campos: Record<string, Field>
  }[]
}

export interface Sabotage {
  /** Short name used in reports and in `sabotagemAceita`. */
  name: string
  endpoint: string
  /** Critical cases must have this one accused: the write itself or a field the test filled. */
  essential: boolean
  priority: number
  payload: Payload
}

/** The same sabotage of the same call, whichever test received it. */
export const sabotageKey = ({ name, endpoint }: Pick<Sabotage, 'name' | 'endpoint'>) =>
  `${name} ${endpoint}`

/**
 * A login at an unusual address: one password and who is entering. A form token is not a password,
 * and a sign-up or a change of password sends more than that and is a write to be proved.
 */
function looksLikeLogin({ enviado }: Call) {
  const passwords = enviado.secretos.filter((name) => PASSWORD.test(name))
  const others = Object.keys(enviado.campos).filter((name) => !REMEMBER.test(name))
  return passwords.length === 1 && others.length <= 1
}

/** Calls to local addresses and hosts the suite authorizes, without authentication. */
function ownCalls(recording: Recording) {
  return recording.chamadas.filter((call) => {
    const { hostname } = new URL(call.origem)
    if (!LOCAL.test(hostname) && !recording.autorizados.includes(hostname)) return false
    return !(call.escrita && (AUTH.test(call.caminho) || looksLikeLogin(call)))
  })
}

const endpointOf = (call: Call) => `${call.metodo} ${call.caminho}`
const targetOf = ({ origem, metodo, caminho }: Call): Target => ({ origem, metodo, caminho })

function savedResponses(calls: Call[]) {
  return calls.map(({ status, cabecalhos, corpo, enviado }) => ({
    status,
    cabecalhos,
    corpo,
    campos: enviado.campos,
  }))
}

/** Calls of one written endpoint, in the order they happened. */
type Group = [Call, ...Call[]]

function writeSabotage(
  calls: Group,
  tipo: string,
  detail: { priority: number; essential?: boolean; campo?: string; opcoes?: string[] },
): Sabotage {
  const [first] = calls
  const { priority, essential = false, campo, opcoes } = detail
  return {
    name: campo === undefined ? tipo : `campo:${campo}`,
    endpoint: endpointOf(first),
    essential,
    priority,
    payload: {
      tipo,
      alvos: [targetOf(first)],
      ...(campo !== undefined && { campo, opcoes: opcoes ?? [] }),
      gravadas: savedResponses(calls),
    },
  }
}

const IDENTIFIERS = new Set(['id', 'ids', 'uuid', 'guid', 'key'])

/** customerId, id_cliente, user[id]: the last name of the path has an identifier word. */
function isIdentifier(field: string) {
  const name = field.split(/[.[\]]+/).findLast(Boolean) ?? ''
  const words = name.replace(/([a-z\d])([A-Z])/g, '$1 $2').split(/[\s_-]+/)
  return words.some((word) => IDENTIFIERS.has(word.toLowerCase()))
}

function fieldSabotages(calls: Group, recording: Recording) {
  const [first] = calls
  return Object.entries(first.enviado.campos).flatMap(([campo, value]) => {
    const filled = typedBy(recording, value)
    if (!filled && (value === '' || (Array.isArray(value) && !value.length))) return []
    const opcoes = choices(recording, value)
    // Another identifier is another record, maybe of someone else: only what the screen offered.
    if (isIdentifier(campo) && !opcoes.length) return []
    const detail = { priority: filled ? 2 : 4, essential: filled, campo, opcoes }
    return [writeSabotage(calls, 'campo', detail)]
  })
}

/** Success answers of the same endpoint recorded anywhere in the suite. */
export type Successes = Map<string, Call[]>

/** Collect one successful answer per written endpoint. */
export function successesOf(recordings: Iterable<Recording>): Successes {
  const found: Successes = new Map()
  for (const recording of recordings)
    for (const call of ownCalls(recording))
      if (call.escrita && call.status < 400) found.set(endpointOf(call), [call])
  return found
}

function endpointSabotages(calls: Call[], recording: Recording, successes: Successes) {
  const [head, ...tail] = calls.filter((call) => call.status < 400)
  const [refused] = calls.filter((call) => call.status >= 400)
  const found: Sabotage[] = []
  if (head) {
    const accepted: Group = [head, ...tail]
    found.push(writeSabotage(accepted, 'nao-grava', { priority: 0, essential: true }))
    found.push(writeSabotage(accepted, 'sucesso-vira-erro', { priority: 3 }))
    found.push(...fieldSabotages(accepted, recording))
  }
  if (refused) {
    const success = successes.get(endpointOf(refused))
    const base = writeSabotage([refused], 'erro-vira-sucesso', { priority: 1 })
    base.payload.gravadas = success ? savedResponses(success) : []
    found.push(base)
  }
  return found
}

function readSabotage(
  tipo: string,
  shapes: ReadShape[],
  priority: number,
  campo?: string,
): Sabotage {
  const calls = shapes.map(({ call }) => call)
  const alvos = [...new Map(calls.map((call) => [endpointOf(call), targetOf(call)])).values()]
  return {
    name: campo === undefined ? tipo : `valor:${campo}`,
    endpoint: alvos.map(({ metodo, caminho }) => `${metodo} ${caminho}`).join(', '),
    essential: false,
    priority,
    payload: { tipo, alvos, ...(campo !== undefined && { campo }) },
  }
}

function readSabotages(calls: Call[], recording: Recording) {
  const shapes = calls.filter((call) => call.status < 300).map((call) => readShape(call, recording))
  const listed = shapes.filter(({ lists }) => lists > 0)
  const filled = shapes.filter((shape) => shape.filled > 0)
  const fields = [...new Set(shapes.flatMap(({ shown }) => shown))]
  return [
    ...(filled.length ? [readSabotage('lista-vazia', listed, 0)] : []),
    ...(filled.length ? [readSabotage('item-a-mais', filled, 1)] : []),
    ...fields.map((field) =>
      readSabotage(
        'valor',
        shapes.filter(({ shown }) => shown.includes(field)),
        2,
        field,
      ),
    ),
  ]
}

/** A test about a failure must notice when the failure does not happen. */
function failureSabotage({ simuladas }: Recording): Sabotage[] {
  const [first] = simuladas
  if (!first) return []
  const payload = { tipo: 'falha-nao-acontece', alvos: [] }
  const endpoint = `${first.metodo} ${first.rota}`
  return [{ name: payload.tipo, endpoint, essential: true, priority: -1, payload }]
}

/**
 * Derive every sabotage that the recording of one test supports, most telling first. A test that
 * writes is attacked on its writes; a read-only test, on what it reads.
 */
export function deriveSabotages(recording: Recording, successes: Successes): Sabotage[] {
  const calls = ownCalls(recording)
  const writes = new Map<string, Call[]>()
  for (const call of calls.filter(({ escrita }) => escrita))
    writes.set(endpointOf(call), [...(writes.get(endpointOf(call)) ?? []), call])
  const onCalls = writes.size
    ? [...writes.values()].flatMap((group) => endpointSabotages(group, recording, successes))
    : readSabotages(calls, recording)
  return [...failureSabotage(recording), ...onCalls].sort(
    (left, right) => left.priority - right.priority,
  )
}
