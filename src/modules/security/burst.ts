import { appendFileSync, readFileSync } from 'node:fs'

import { isRecord } from '../../contracts/record.js'
import type { SecurityMission } from '../../contracts/security.js'
import type { BurstRules } from './report/burst-script.js'
import { assertInScope, ScopeError } from './scope.js'

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const METHODS = new Set(['GET', 'HEAD', ...MUTATING])
const DEFAULT_COUNT = 20
const SAFE_COUNT = 5
const MAX_COUNT = 50
const TIMEOUT_MS = 20_000
const MAX_BODY = 262_144

/** A bare $VAR outside a string (`"slot_id": $SLOT`) is read as a placeholder, not as bad JSON. */
function withPlaceholders(text: string): string {
  let out = ''
  let inString = false
  for (let at = 0; at < text.length; at++) {
    const ch = text[at] ?? ''
    const found =
      inString || ch !== '$'
        ? null
        : /^\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/.exec(text.slice(at))
    if (found) {
      out += '"\\u0001$' + (found[1] ?? found[2] ?? '') + '"'
      at += found[0].length - 1
      continue
    }
    if (inString && ch === '\\') out += ch + (text[++at] ?? '')
    else {
      if (ch === '"') inString = !inString
      out += ch
    }
  }
  return out
}

/** Parse the text of a pedido; a variable in a number or bare position is accepted. */
export function parseBurstText(text: string): unknown {
  const clean = text.replace(/^\uFEFF/, '')
  try {
    return JSON.parse(clean)
  } catch {
    try {
      return JSON.parse(withPlaceholders(clean))
    } catch (error) {
      throw new Error(
        'o pedido não é JSON válido: ' + (error instanceof Error ? error.message : String(error)),
        { cause: error },
      )
    }
  }
}

/** Read a pedido file from disk. */
export function readBurstFile(path: string): unknown {
  return parseBurstText(readFileSync(path, 'utf8'))
}

/** The body as text: an object becomes JSON with its placeholders back as $NAME. */
export function bodyOf(body: unknown): { text: string | undefined; json: boolean } {
  if (typeof body === 'string' || body === undefined) return { text: body, json: false }
  const text = JSON.stringify(body).replace(/"\\u0001(\$[A-Za-z_]\w*)"/g, '$1')
  return { text, json: true }
}

export interface BurstSpec {
  method: string
  url: string
  headers: Record<string, string>
  body?: string | undefined
  /** True when the body came from a JSON object: values go into it JSON-escaped. */
  bodyJson?: boolean
  /** Number of simultaneous requests. Defaults to the mission limit, at most 20. */
  n?: number | undefined
  /** simultaneo (default): released together; sequencial: one after another, same caps. */
  modo?: 'simultaneo' | 'sequencial' | undefined
  /** Dotted JSON paths of the response body to tally. */
  campos: string[]
  /** Environment variables the request may read, besides BASE. */
  variaveis: string[]
}

type Env = Record<string, string | undefined>

function text(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value) throw new Error(`pedido: "${name}" é obrigatório`)
  return value
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

function requestedCount(value: unknown, override: number | undefined): number | undefined {
  const requested = override ?? (typeof value === 'number' ? value : undefined)
  if (requested === undefined) return undefined
  if (!Number.isInteger(requested) || requested < 1)
    throw new Error('pedido: n deve ser um número inteiro de 1 a ' + MAX_COUNT)
  return requested
}

/** Validate the small JSON file that describes the request to repeat. */
export function parseBurstSpec(value: unknown, override?: number): BurstSpec {
  if (!isRecord(value)) throw new Error('pedido: o arquivo deve conter um objeto JSON')
  const method = text(value['method'] ?? 'GET', 'method').toUpperCase()
  if (!METHODS.has(method))
    throw new Error('pedido: method deve ser GET, POST, PUT, PATCH ou DELETE')
  const headers = isRecord(value['headers']) ? value['headers'] : {}
  const { text: bodyText, json: bodyJson } = bodyOf(value['body'])
  return {
    method,
    url: text(value['url'], 'url'),
    headers: Object.fromEntries(
      Object.entries(headers).map(([key, item]) => [key, String(item).replaceAll('\u0001', '')]),
    ),
    body: bodyText,
    bodyJson,
    n: requestedCount(value['n'], override),
    modo: value['modo'] === 'sequencial' ? 'sequencial' : undefined,
    campos: strings(value['campos']),
    variaveis: strings(value['variaveis']),
  }
}

/** The numbers a burst script must enforce for a mission (cap 0 means bursts are not allowed). */
export function burstRules(mission: SecurityMission): BurstRules {
  const declared = Math.min(MAX_COUNT, mission.rajada_max ?? DEFAULT_COUNT)
  const reset = mission.comando_reset?.trim()
  const scope = { urls: mission.urls, exclusoes: mission.exclusoes }
  if (mission.intensidade === 'passivo') return { cap: 0, mutating: false, reset, scope }
  if (mission.intensidade === 'seguro')
    return { cap: Math.min(declared, SAFE_COUNT), mutating: false, reset, scope }
  return { cap: declared, mutating: true, reset, scope }
}

/** Largest burst the mission allows: none when passive, a few when safe, up to rajada_max when active. */
export function burstLimit(mission: SecurityMission, spec: BurstSpec): number {
  if (mission.intensidade === 'passivo')
    throw new ScopeError(['a rajada exige intensidade seguro (até 5 leituras) ou ativo'])
  if (MUTATING.has(spec.method) && mission.intensidade !== 'ativo')
    throw new ScopeError([`a rajada ${spec.method} muda estado e exige intensidade ativo`])
  const declared = Math.min(MAX_COUNT, mission.rajada_max ?? DEFAULT_COUNT)
  return mission.intensidade === 'ativo' ? declared : Math.min(declared, SAFE_COUNT)
}

/** True when position `upTo` of a JSON text lies inside a string. */
function insideString(text: string, upTo: number): boolean {
  let inside = false
  for (let at = 0; at < upTo; at++) {
    if (text[at] === '\\' && inside) at++
    else if (text[at] === '"') inside = !inside
  }
  return inside
}

interface Scope {
  env: Env
  allowed: ReadonlySet<string>
}

/** The value of one $NAME of a pedido: it must be listed and exported. */
function valueOf(name: string, scope: Scope): string {
  if (!scope.allowed.has(name))
    throw new Error(
      `pedido: a variável ${name} não está em "variaveis" do pedido; liste só as variáveis da preparação que o pedido usa`,
    )
  const value = scope.env[name]
  if (value === undefined)
    throw new Error(
      `pedido: a variável ${name} não está exportada; rode a preparação no mesmo terminal (export ${name}=...)`,
    )
  return value
}

function expand(template: string, index: number, scope: Scope, json = false): string {
  return template
    .replaceAll('{i}', String(index))
    .replace(/\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/g, (...match: unknown[]) => {
      const [, braced, bare, offset, whole] = match
      const name = String(braced ?? bare ?? '')
      const value = valueOf(name, scope)
      const quoted = json && insideString(String(whole), Number(offset))
      return quoted ? JSON.stringify(value).slice(1, -1) : value
    })
}

interface Outcome {
  status: string
  body: string
}

async function send(
  spec: BurstSpec,
  index: number,
  context: { env: Env; allowed: ReadonlySet<string>; gate: Promise<void> },
): Promise<Outcome> {
  const headers = Object.fromEntries(
    Object.entries(spec.headers).map(([key, value]) => [key, expand(value, index, context)]),
  )
  const body =
    spec.body === undefined ? undefined : expand(spec.body, index, context, spec.bodyJson)
  const url = expand(spec.url, index, context)
  await context.gate
  try {
    const response = await fetch(url, {
      method: spec.method,
      headers,
      body: body ?? null,
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    return { status: String(response.status), body: (await response.text()).slice(0, MAX_BODY) }
  } catch (error) {
    const reason = error instanceof Error ? error.name : 'desconhecido'
    return { status: 'erro:' + reason, body: '' }
  }
}

function pick(body: string, path: string): string {
  let current: unknown
  try {
    current = JSON.parse(body)
  } catch {
    return '-'
  }
  for (const part of path.split('.')) {
    if (!isRecord(current) && !Array.isArray(current)) return '-'
    current = isRecord(current) ? current[part] : current[Number(part)]
  }
  return current === undefined
    ? '-'
    : typeof current === 'string'
      ? current
      : JSON.stringify(current)
}

function histogram(values: readonly string[], limit = 8): string {
  const counts = new Map<string, number>()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  return [...counts]
    .sort((left, right) => right[1] - left[1])
    .slice(0, limit)
    .map(([value, count]) => `${value.slice(0, 40)} x ${count}`)
    .join('; ')
}

/**
 * Release N copies of one request at the same moment (a shared gate opens after all are
 * prepared) and summarise status codes and selected response fields. The mission decides the
 * allowed size, every URL is scope-checked and each burst is appended to the evidence log.
 */
export async function runBurst(
  spec: BurstSpec,
  mission: SecurityMission,
  options: { env?: Env; logFile?: string } = {},
): Promise<string> {
  const env = options.env ?? process.env
  const limit = burstLimit(mission, spec)
  const count = spec.n ?? Math.min(DEFAULT_COUNT, limit)
  if (count > limit)
    throw new ScopeError([`n=${count} excede o limite da missão para a rajada (${limit})`])
  const allowed = new Set(['BASE', ...spec.variaveis])
  const urls = Array.from({ length: count }, (_unused, index) =>
    expand(spec.url, index, { env, allowed }),
  )
  for (const url of new Set(urls)) assertInScope(url, mission)
  let open: () => void = () => undefined
  const gate = new Promise<void>((resolve) => {
    open = resolve
  })
  const started = Date.now()
  const outcomes: Outcome[] = []
  if (spec.modo === 'sequencial') {
    open()
    for (let index = 0; index < count; index++)
      outcomes.push(await send(spec, index, { env, allowed, gate }))
  } else {
    const pending = urls.map((_url, index) => send(spec, index, { env, allowed, gate }))
    open()
    outcomes.push(...(await Promise.all(pending)))
  }
  const statuses = histogram(outcomes.map((item) => item.status))
  if (options.logFile)
    appendFileSync(
      options.logFile,
      JSON.stringify({
        em: new Date().toISOString(),
        n: count,
        metodo: spec.method,
        url: spec.url,
        status: statuses,
      }) + '\n',
    )
  return [
    `Rajada de ${count} pedidos ${spec.method} ${spec.url} ${spec.modo === 'sequencial' ? 'enviados em sequência' : 'liberados juntos'}, concluída em ${Date.now() - started} ms.`,
    `Status: ${statuses}`,
    ...spec.campos.map(
      (field) => `Campo ${field}: ${histogram(outcomes.map((item) => pick(item.body, field)))}`,
    ),
  ].join('\n')
}
