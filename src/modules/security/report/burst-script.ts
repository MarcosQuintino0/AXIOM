import { isRecord } from '../../../contracts/record.js'
import { bodyOf, parseBurstText } from '../burst.js'

/** File name of the n-th burst script of a finding, the same in the report and in provas.sh. */
export function burstFileName(findingId: string, ordinal: number): string {
  return ordinal <= 1 ? `rajada-${findingId}.mjs` : `rajada-${findingId}.${ordinal}.mjs`
}

export interface BurstRules {
  cap: number
  mutating: boolean
  /** The mission reset command, so cards can tell the reader to redo the preparation. */
  reset?: string | undefined
  /** The mission URLs and exclusions, so node scripts can be held to them at run time. */
  scope?: { urls: string[]; exclusoes: string[] } | undefined
}

interface Plan {
  variables: string[]
  count: number | undefined
  sequential: boolean
  request: Record<string, unknown>
  jsonBody: boolean
  fields: unknown[]
}

function planOf(specJson: string): Plan | undefined {
  let spec: unknown
  try {
    spec = parseBurstText(specJson)
  } catch {
    return undefined
  }
  if (!isRecord(spec) || typeof spec['url'] !== 'string') return undefined
  const count =
    typeof spec['n'] === 'number' ? Math.max(1, Math.min(50, Math.floor(spec['n']))) : undefined
  const { text: bodyText, json: jsonBody } = bodyOf(spec['body'])
  const request = {
    method: typeof spec['method'] === 'string' ? spec['method'].toUpperCase() : 'GET',
    url: spec['url'],
    headers: isRecord(spec['headers']) ? spec['headers'] : {},
    body: bodyText,
  }
  const variables = Array.isArray(spec['variaveis'])
    ? spec['variaveis'].filter((item) => typeof item === 'string')
    : []
  return {
    count,
    jsonBody,
    request,
    variables,
    sequential: spec['modo'] === 'sequencial',
    fields: Array.isArray(spec['campos']) ? spec['campos'] : [],
  }
}

function header(plan: Plan, rules: BurstRules): string {
  const { request, fields, variables } = plan
  const count = plan.count ?? Math.min(20, rules.cap)
  return `// rajada.mjs: dispara ${count} pedidos (no máximo ${rules.cap} nesta missão) ${plan.sequential ? 'em sequência' : 'ao mesmo tempo'} e conta os resultados.
const request = ${JSON.stringify(request, null, 2)}
const fields = ${JSON.stringify(fields)}
const allowed = ${JSON.stringify(['BASE', ...variables])}
const count = ${count}
const sequential = ${plan.sequential}
const jsonBody = ${plan.jsonBody}
if (count > ${rules.cap}) throw new Error('A missão permite no máximo ${rules.cap} pedidos por rajada')
`
}

/**
 * A short Node script that fires the same synchronized burst without the QA CLI, so a reader
 * with only Node 18 or newer can reproduce a race. Variables come from the environment.
 */
export function portableBurstScript(specJson: string, rules: BurstRules): string | undefined {
  const plan = planOf(specJson)
  if (!plan || rules.cap < 1) return undefined
  const method = String(plan.request['method'])
  if (!rules.mutating && method !== 'GET' && method !== 'HEAD') return undefined
  return header(plan, rules) + BODY
}

const BODY = `const inside = (text, upTo) => {
  let open = false
  for (let at = 0; at < upTo; at++) {
    if (text[at] === '\\\\' && open) at++
    else if (text[at] === '"') open = !open
  }
  return open
}
const fill = (text, i, json = false) =>
  String(text)
    .replaceAll('{i}', i)
    .replace(/\\$(?:\\{([A-Za-z_]\\w*)\\}|([A-Za-z_]\\w*))/g, (_all, braced, bare, offset, whole) => {
      const name = braced ?? bare
      if (!allowed.includes(name)) throw new Error('Variável não permitida: ' + name)
      if (process.env[name] === undefined) throw new Error('Defina ' + name + ' antes (export ' + name + '=...)')
      return json && inside(whole, offset) ? JSON.stringify(process.env[name]).slice(1, -1) : process.env[name]
    })
const prepared = Array.from({ length: count }, (_unused, i) => ({
  url: fill(request.url, i),
  headers: Object.fromEntries(Object.entries(request.headers).map(([k, v]) => [k, fill(v, i)])),
  body: request.body === undefined ? undefined : fill(request.body, i, jsonBody),
}))
let open
const gate = new Promise((resolve) => (open = resolve))
const send = async (item) => {
  await gate
  try {
    const response = await fetch(item.url, {
      method: request.method,
      headers: item.headers,
      body: item.body,
      redirect: 'manual',
      signal: AbortSignal.timeout(20000),
    })
    return { status: String(response.status), text: await response.text() }
  } catch {
    return { status: 'erro', text: '' }
  }
}
const results = []
if (sequential) {
  open()
  for (const item of prepared) results.push(await send(item))
} else {
  const tasks = prepared.map((item) => send(item))
  open()
  results.push(...(await Promise.all(tasks)))
}
const tally = (values) => {
  const counts = {}
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1
  return Object.entries(counts).map(([value, n]) => value + ' x ' + n).join('; ')
}
console.log('Status:', tally(results.map((r) => r.status)))
for (const field of fields)
  console.log('Campo ' + field + ':', tally(results.map((r) => {
    try { return String(field.split('.').reduce((o, k) => o?.[k], JSON.parse(r.text))) } catch { return '-' }
  })))
`
