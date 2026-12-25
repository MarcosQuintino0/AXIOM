import type { Equivalencia } from '../../../contracts/performance.js'
import { isRecord } from '../../../contracts/record.js'
import { type HttpResult, request } from '../../../tools/performance/http.js'
import { expandVariables } from '../shared/variables.js'
import { callHeaders, isRead, matchesApi, type ProbeFile, type ProbeRequest } from './requests.js'

const MAX_DIFFERENCES = 20

type Difference = Equivalencia['diferencas'][number]

function member(value: unknown, key: string): unknown {
  if (Array.isArray(value)) return value[Number(key)]
  return isRecord(value) ? value[key] : undefined
}

function tokenAt(body: string, path: string): string {
  let value: unknown = JSON.parse(body)
  for (const key of path.split('.')) value = member(value, key)
  if (typeof value !== 'string' || !value) throw new Error('Login sem o campo de token: ' + path)
  return value
}

/** Address of a request. It can never leave the backend of the mission. */
export function targetUrl(base: string, path: string): string {
  const url = new URL(base.replace(/\/$/, '') + path)
  if (url.host !== new URL(base).host) throw new Error('Caminho fora do backend: ' + path)
  return url.toString()
}

/** Log every declared user in. Tokens stay in memory only. */
export async function loginUsers(
  file: ProbeFile,
  base: string,
  env: NodeJS.ProcessEnv,
): Promise<Map<string, string>> {
  const tokens = new Map<string, string>()
  for (const [name, login] of Object.entries(file.usuarios)) {
    const response = await request({
      url: targetUrl(base, login.caminho),
      method: 'POST',
      body: expandVariables(login.corpo, env),
    })
    if (response.status >= 300) throw new Error(`Login de ${name} falhou: ${response.status}`)
    tokens.set(name, tokenAt(response.body, login.campo_token))
  }
  return tokens
}

/** The APIs worth analysing are the slow ones, so a call may take long. */
const CALL_TIMEOUT_MS = 120_000

/** Send one declared request with the token of its user. */
export function send(
  item: ProbeRequest,
  base: string,
  tokens: ReadonlyMap<string, string>,
): Promise<HttpResult> {
  const token = item.usuario ? tokens.get(item.usuario) : undefined
  return request({
    url: targetUrl(base, item.caminho),
    method: item.metodo,
    timeoutMs: CALL_TIMEOUT_MS,
    headers: callHeaders(item),
    ...(token ? { token } : {}),
    ...(item.corpo === undefined ? {} : { body: item.corpo }),
  })
}

export interface Collected {
  item: ProbeRequest
  requisicao: string
  resposta: HttpResult
}

/** Any 2xx status. */
export const succeeded = (response: HttpResult) => response.status >= 200 && response.status < 300

/** A refused login or a server error on the measured API means a wrong user or environment. */
export function rejectBrokenResponses(
  collected: readonly Collected[],
  api: string,
  version: string,
): void {
  const broken = collected.find(
    ({ item, resposta }) =>
      matchesApi(item, api) && (resposta.status === 401 || resposta.status >= 500),
  )
  if (broken)
    throw new Error(
      `Na versão "${version}", ${broken.requisicao} respondeu ${broken.resposta.status}. Confira o usuário de teste e o ambiente antes de medir.`,
    )
}

/** How each call of the measured API answered, and what to do when none succeeded. */
export function refusalDetails(
  original: readonly Collected[],
  changed: readonly Collected[],
  api: string,
): string {
  const lines = original.flatMap(({ item, requisicao, resposta }, index) => {
    const other = changed[index]
    if (!other || !matchesApi(item, api)) return []
    return [
      `${requisicao} respondeu ${resposta.status} na original e ${other.resposta.status} na alterada`,
    ]
  })
  if (!lines.length) return ''
  return `${lines.slice(0, 5).join('; ')}. Se a API exige um passo anterior (como abrir um período ou aceitar um termo), deixe esse estado pronto na massa, pelo comando "restaurar": a comparação de respostas só envia leituras.`
}

/** Calls of the file that the response comparison never sends. */
export const skippedWrites = ({ requisicoes }: ProbeFile): number =>
  requisicoes.filter((item) => !isRead(item)).length

/** Requests of the measured API that succeeded in both versions. */
export function apiSupport(
  original: readonly Collected[],
  changed: readonly Collected[],
  api: string,
): number {
  return original.filter(({ item, resposta }, index) => {
    const other = changed[index]
    return !!other && matchesApi(item, api) && succeeded(resposta) && succeeded(other.resposta)
  }).length
}

/** Responses of the reads of one version. */
export async function collectResponses(
  file: ProbeFile,
  base: string,
  env: NodeJS.ProcessEnv,
): Promise<Collected[]> {
  const tokens = await loginUsers(file, base, env)
  const collected = []
  for (const item of file.requisicoes.filter(isRead))
    collected.push({
      item,
      requisicao: `${item.metodo} ${item.caminho}${item.usuario ? ` (${item.usuario})` : ''}`,
      resposta: await send(item, base, tokens),
    })
  return collected
}

const shown = (value: unknown) => (value === undefined ? 'ausente' : JSON.stringify(value))

interface Walk {
  ignored: ReadonlySet<string>
  found: { caminho: string; original: string; alterada: string }[]
}

/** Field by field, arrays by position: a different order is a difference. */
const isNode = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

function childPath(parent: object, path: string, key: string): string {
  if (Array.isArray(parent)) return `${path}[${key}]`
  return path ? `${path}.${key}` : key
}

function walk(before: unknown, after: unknown, path: string, state: Walk): void {
  if (state.found.length >= MAX_DIFFERENCES || state.ignored.has(path.replace(/\[\d+\]/g, '[]')))
    return
  if (isNode(before) && isNode(after) && Array.isArray(before) === Array.isArray(after)) {
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)]))
      walk(before[key], after[key], childPath(before, path, key), state)
  } else if (before !== after)
    state.found.push({
      caminho: path || '(corpo)',
      original: shown(before).slice(0, 200),
      alterada: shown(after).slice(0, 200),
    })
}

function parsed(response: HttpResult): unknown {
  try {
    const body: unknown = JSON.parse(response.body)
    return body
  } catch {
    return response.body
  }
}

/** Status and body differences of one request. */
function responseDifferences(
  original: HttpResult,
  changed: HttpResult,
  ignored: readonly string[],
): Walk['found'] {
  const state: Walk = { ignored: new Set(ignored), found: [] }
  if (original.status !== changed.status)
    state.found.push({
      caminho: 'status',
      original: String(original.status),
      alterada: String(changed.status),
    })
  walk(parsed(original), parsed(changed), '', state)
  return state.found
}

/** Compare the responses of both versions, pair by pair. */
export function compareResponses(
  original: readonly { requisicao: string; resposta: HttpResult }[],
  changed: readonly { requisicao: string; resposta: HttpResult }[],
  ignored: readonly string[],
): Equivalencia {
  const diferencas: Difference[] = []
  let iguais = 0
  for (const [index, item] of original.entries()) {
    const other = changed[index]
    if (!other) continue
    const found = responseDifferences(item.resposta, other.resposta, ignored)
    if (!found.length) iguais++
    diferencas.push(...found.map((entry) => ({ requisicao: item.requisicao, ...entry })))
  }
  return {
    comparadas: original.length,
    iguais,
    diferencas: diferencas.slice(0, MAX_DIFFERENCES),
    requisicoes: original.map((item) => item.requisicao),
  }
}
