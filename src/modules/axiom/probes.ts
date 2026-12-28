/** One operator-authorized read of a single top-level scalar field. */
export interface Probe {
  name: string
  path: string
  field: string
  expected: string
}

/** Result of reading one probe twice. */
export interface Observation {
  name: string
  expected: string
  actual: string
  repeat: string
  status: 'passed' | 'failed' | 'unknown'
  steps: string[]
}

type Reading = { value: string } | { problem: string }

const MAX_PROBES = 12
const MAX_BODY_BYTES = 65_536
const TIMEOUT_MS = 5_000
const NOT_OBSERVED = ''
const BASE_PATTERN = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})$/
// Percent signs and backslashes are absent on purpose: no encoded traversal can be expressed.
const PATH_PATTERN = /^\/[A-Za-z0-9._~/-]{0,511}$/
const CONCLUSIONS: Record<Observation['status'], string> = {
  passed: 'as duas leituras retornaram o valor esperado.',
  failed: 'as duas leituras retornaram o mesmo valor divergente.',
  unknown: 'inconclusivo, por leitura sem valor ou valores diferentes entre si.',
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function isSafePath(path: unknown): path is string {
  if (typeof path !== 'string' || !PATH_PATTERN.test(path) || path.includes('//')) return false
  return !path.split('/').some((segment) => segment === '.' || segment === '..')
}

function isProbe(value: unknown): value is Probe {
  if (!isRecord(value)) return false
  const { name, path, field, expected } = value
  return (
    isText(name) &&
    isSafePath(path) &&
    isText(field) &&
    isText(expected) &&
    expected.trim().length > 0
  )
}

/** Return only a validated loopback origin for display or GET requests. */
export function authorizedOrigin(base: string): string {
  const port = BASE_PATTERN.exec(base)?.[1]
  if (port === undefined || Number(port) > 65_535) {
    throw new Error('Base do laboratório inválida: use exatamente http://127.0.0.1:<porta>.')
  }
  return new URL(base).origin
}

function targetUrl(origin: string, path: string): URL {
  const url = new URL(path, origin)
  if (url.origin !== origin || url.pathname !== path) {
    throw new Error('Caminho de verificação fora da origem autorizada.')
  }
  return url
}

/** Copy of the probes with only their known fields. Throws when one of them is not safe. */
export function checkedProbes(probes: readonly Probe[]): Probe[] {
  if (!Array.isArray(probes) || probes.length > MAX_PROBES) {
    throw new Error(`Configuração inválida: informe no máximo ${MAX_PROBES} verificações.`)
  }
  return Array.from(probes, (candidate: unknown) => {
    if (!isProbe(candidate)) throw new Error('Configuração de verificação inválida.')
    const { name, path, field, expected } = candidate
    return { name, path, field, expected }
  })
}

async function readBody(response: Response): Promise<string | undefined> {
  const reader = response.body?.getReader()
  if (reader === undefined) return ''
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const part = await reader.read()
    if (part.done) break
    const data: unknown = part.value
    if (!(data instanceof Uint8Array) || size + data.byteLength > MAX_BODY_BYTES) {
      await reader.cancel()
      return undefined
    }
    size += data.byteLength
    chunks.push(data)
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))
}

function fieldReading(text: string, field: string): Reading {
  let document: unknown
  try {
    document = JSON.parse(text)
  } catch {
    return { problem: 'a resposta não é um JSON válido' }
  }
  if (!isRecord(document)) return { problem: 'a resposta não é um objeto JSON' }
  if (!Object.hasOwn(document, field)) return { problem: 'o campo não está na resposta' }
  return scalar(document[field])
}

function scalar(item: unknown): Reading {
  if (typeof item === 'string' && (!item.trim() || item.length > 500))
    return { problem: 'valor vazio ou muito longo' }
  if (item === null || typeof item === 'string' || typeof item === 'boolean') {
    return { value: String(item) }
  }
  if (typeof item === 'number' && Number.isFinite(item)) {
    if (Number.isInteger(item) && !Number.isSafeInteger(item))
      return { problem: 'inteiro fora da faixa segura' }
    return { value: String(item) }
  }
  return { problem: 'o campo não contém um valor escalar' }
}

async function responseReading(response: Response, field: string): Promise<Reading> {
  if (!response.ok) {
    await response.body?.cancel()
    return { problem: `o serviço respondeu com status HTTP ${response.status}` }
  }
  const text = await readBody(response)
  if (text === undefined) return { problem: 'a resposta excedeu o limite de tamanho' }
  return fieldReading(text, field)
}

type Permit = () => Promise<boolean>

async function readOnce(
  url: URL,
  field: string,
  signal: AbortSignal,
  permit?: Permit,
): Promise<Reading> {
  if (permit && !(await permit())) return { problem: 'a autorização deixou de valer' }
  if (signal.aborted) return { problem: 'não iniciada, pois a verificação foi cancelada' }
  const timeout = AbortSignal.timeout(TIMEOUT_MS)
  try {
    const response = await fetch(url, {
      method: 'GET',
      redirect: 'error',
      credentials: 'omit',
      signal: AbortSignal.any([signal, timeout]),
    })
    return await responseReading(response, field)
  } catch {
    if (signal.aborted) return { problem: 'a verificação foi cancelada' }
    if (timeout.aborted) return { problem: 'o tempo limite foi esgotado' }
    return { problem: 'houve falha de transporte, redirecionamento recusado ou corpo ilegível' }
  }
}

function classify(expected: string, first: Reading, second: Reading): Observation['status'] {
  if (!('value' in first) || !('value' in second) || first.value !== second.value) return 'unknown'
  return first.value === expected ? 'passed' : 'failed'
}

function describeRead(order: number, url: URL, field: string, reading: Reading): string {
  const outcome =
    'value' in reading
      ? `o campo ${JSON.stringify(field)} retornou ${JSON.stringify(reading.value)}`
      : reading.problem
  return `${order}ª leitura (GET ${url.href}, sem credenciais nem redirecionamentos): ${outcome}.`
}

async function observe(
  url: URL,
  probe: Probe,
  signal: AbortSignal,
  permit?: Permit,
): Promise<Observation> {
  const first = await readOnce(url, probe.field, signal, permit)
  const second = await readOnce(url, probe.field, signal, permit)
  const status = classify(probe.expected, first, second)
  return {
    name: probe.name,
    expected: probe.expected,
    actual: 'value' in first ? first.value : NOT_OBSERVED,
    repeat: 'value' in second ? second.value : NOT_OBSERVED,
    status,
    steps: [
      describeRead(1, url, probe.field, first),
      describeRead(2, url, probe.field, second),
      `Comparação com o esperado ${JSON.stringify(probe.expected)}: ${CONCLUSIONS[status]}`,
    ],
  }
}

/**
 * Verifies lab responses with two sequential, credential-free GETs per probe.
 *
 * The caller owns the operator-authorized base and paths; they must never come from the browser
 * or a ticket. The whole configuration is validated first and fails closed: an invalid base,
 * an invalid probe or more than 12 probes rejects with an `Error` before any request.
 * Runtime problems (HTTP, transport, timeout, abort, unreadable or missing field) never reject;
 * they yield `unknown`. Once `signal` is aborted no further request is started.
 *
 * Strings, finite numbers, booleans and `null` are scalars, compared as `String(value)` after
 * JSON parsing (so `1.0` is observed as `"1"`). A reading without a value is an empty string.
 *
 * @param base Exactly `http://127.0.0.1:<port>`, without a trailing slash.
 * @param probes Up to 12 operator-configured probes.
 * @param signal Cancels the verification.
 * @param permit Optional authorization checked immediately before each GET.
 * @returns One observation per probe, in the given order.
 */
export async function verify(
  base: string,
  probes: Probe[],
  signal: AbortSignal,
  permit?: Permit,
): Promise<Observation[]> {
  const origin = authorizedOrigin(base)
  const targets = checkedProbes(probes).map((probe) => ({
    probe,
    url: targetUrl(origin, probe.path),
  }))
  const observations: Observation[] = []
  for (const { probe, url } of targets) {
    observations.push(await observe(url, probe, signal, permit))
  }
  return observations
}
