import { isRecord } from '../../contracts/record.js'
import type { SecurityMission } from '../../contracts/security.js'
import { assertInScope } from './scope.js'

const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])
const DEFAULT_COUNT = 20
const MAX_COUNT = 50
const TIMEOUT_MS = 20_000

export interface BurstSpec {
  method: string
  url: string
  headers: Record<string, string>
  body?: string | undefined
  /** Number of simultaneous requests. */
  n: number
  /** Dotted JSON paths of the response body to tally. */
  campos: string[]
}

function text(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value) throw new Error(`pedido: "${name}" é obrigatório`)
  return value
}

/** Validate the small JSON file that describes the request to repeat. */
export function parseBurstSpec(value: unknown, override?: number): BurstSpec {
  if (!isRecord(value)) throw new Error('pedido: o arquivo deve conter um objeto JSON')
  const method = text(value['method'] ?? 'GET', 'method').toUpperCase()
  if (!METHODS.has(method))
    throw new Error('pedido: method deve ser GET, POST, PUT, PATCH ou DELETE')
  const headers = isRecord(value['headers']) ? value['headers'] : {}
  const requested = override ?? (typeof value['n'] === 'number' ? value['n'] : DEFAULT_COUNT)
  const fields = Array.isArray(value['campos']) ? value['campos'] : []
  const body = value['body']
  return {
    method,
    url: text(value['url'], 'url'),
    headers: Object.fromEntries(Object.entries(headers).map(([key, item]) => [key, String(item)])),
    body: typeof body === 'string' ? body : body === undefined ? undefined : JSON.stringify(body),
    n: Math.max(1, Math.min(MAX_COUNT, Math.floor(requested))),
    campos: fields.filter((item): item is string => typeof item === 'string'),
  }
}

/** Replace {i} with the request number and $NAME or ${NAME} with an environment variable. */
function expand(template: string, index: number, env: Record<string, string | undefined>) {
  return template
    .replaceAll('{i}', String(index))
    .replace(
      /\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/g,
      (_match, braced?: string, bare?: string) => {
        const name = braced ?? bare ?? ''
        const value = env[name]
        if (value === undefined)
          throw new Error(
            `pedido: a variável ${name} não está exportada; rode a preparação no mesmo terminal (export ${name}=...)`,
          )
        return value
      },
    )
}

interface Outcome {
  status: string
  body: string
}

async function send(
  spec: BurstSpec,
  index: number,
  env: Record<string, string | undefined>,
  gate: Promise<void>,
): Promise<Outcome> {
  const headers = Object.fromEntries(
    Object.entries(spec.headers).map(([key, value]) => [key, expand(value, index, env)]),
  )
  const body = spec.body === undefined ? undefined : expand(spec.body, index, env)
  const url = expand(spec.url, index, env)
  await gate
  try {
    const response = await fetch(url, {
      method: spec.method,
      headers,
      body: body ?? null,
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    return { status: String(response.status), body: await response.text() }
  } catch {
    return { status: 'erro', body: '' }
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
 * prepared) and summarise status codes and selected response fields. Every URL is scope-checked.
 */
export async function runBurst(
  spec: BurstSpec,
  mission: SecurityMission,
  env: Record<string, string | undefined> = process.env,
): Promise<string> {
  const urls = Array.from({ length: spec.n }, (_unused, index) => expand(spec.url, index, env))
  for (const url of new Set(urls)) assertInScope(url, mission)
  let open: () => void = () => undefined
  const gate = new Promise<void>((resolve) => {
    open = resolve
  })
  const started = Date.now()
  const pending = urls.map((_url, index) => send(spec, index, env, gate))
  open()
  const outcomes = await Promise.all(pending)
  const lines = [
    `Rajada de ${spec.n} pedidos ${spec.method} ${spec.url} liberados juntos, concluída em ${Date.now() - started} ms.`,
    `Status: ${histogram(outcomes.map((item) => item.status))}`,
    ...spec.campos.map(
      (field) => `Campo ${field}: ${histogram(outcomes.map((item) => pick(item.body, field)))}`,
    ),
  ]
  return lines.join('\n')
}
