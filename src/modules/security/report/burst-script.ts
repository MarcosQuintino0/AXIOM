import { isRecord } from '../../../contracts/record.js'

interface Plan {
  count: number
  request: Record<string, unknown>
  fields: unknown[]
}

function planOf(specJson: string): Plan | undefined {
  let spec: unknown
  try {
    spec = JSON.parse(specJson)
  } catch {
    return undefined
  }
  if (!isRecord(spec) || typeof spec['url'] !== 'string') return undefined
  const count =
    typeof spec['n'] === 'number' ? Math.max(1, Math.min(50, Math.floor(spec['n']))) : 20
  const body = spec['body']
  const request = {
    method: typeof spec['method'] === 'string' ? spec['method'].toUpperCase() : 'GET',
    url: spec['url'],
    headers: isRecord(spec['headers']) ? spec['headers'] : {},
    body: typeof body === 'string' ? body : body === undefined ? undefined : JSON.stringify(body),
  }
  return { count, request, fields: Array.isArray(spec['campos']) ? spec['campos'] : [] }
}

/**
 * A short Node script that fires the same synchronized burst without the QA CLI, so a reader
 * with only Node 18 or newer can reproduce a race. Variables come from the environment.
 */
export function portableBurstScript(specJson: string): string | undefined {
  const plan = planOf(specJson)
  if (!plan) return undefined
  const { count, request, fields } = plan
  return `// rajada.mjs: dispara ${count} pedidos ao mesmo tempo e conta os resultados.
const request = ${JSON.stringify(request, null, 2)}
const fields = ${JSON.stringify(fields)}
const fill = (text, i) =>
  String(text)
    .replaceAll('{i}', i)
    .replace(/\\$\\{?([A-Za-z_]\\w*)\\}?/g, (_all, name) => {
      if (process.env[name] === undefined) throw new Error('Defina ' + name + ' antes (export ' + name + '=...)')
      return process.env[name]
    })
let open
const gate = new Promise((resolve) => (open = resolve))
const send = async (i) => {
  await gate
  try {
    const headers = Object.fromEntries(Object.entries(request.headers).map(([k, v]) => [k, fill(v, i)]))
    const body = request.body === undefined ? undefined : fill(request.body, i)
    const response = await fetch(fill(request.url, i), { method: request.method, headers, body })
    return { status: String(response.status), text: await response.text() }
  } catch {
    return { status: 'erro', text: '' }
  }
}
const tasks = Array.from({ length: ${count} }, (_unused, i) => send(i))
open()
const results = await Promise.all(tasks)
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
}
