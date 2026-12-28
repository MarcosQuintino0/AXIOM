import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'

import { arrayOf, isRecord, requireThat } from '../../src/core/shared/assertions.js'

const maxBodyBytes = 256 * 1024
const host = '127.0.0.1'
// The engine opens the mission address in a browser session before it calls the API.
const landingPage = '<!doctype html><html lang="en"><title>Exercise API</title></html>'

/** Longest sequence accepted in one exercise. */
export const maxSequenceSteps = 100

/** One flat step, or the flat result of a sequence. */
export type ExerciseRecord = Record<string, string | number | boolean>

/** Private and synchronous. It receives a whole sequence and must not keep state between calls. */
export type Simulator = (steps: ExerciseRecord[]) => ExerciseRecord

function isScalar(value: unknown): value is string | number | boolean {
  return (
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  )
}

/** Accept only a nonempty record without nested, null or nonfinite values. */
export function isExerciseRecord(value: unknown): value is ExerciseRecord {
  return isRecord(value) && Object.keys(value).length > 0 && Object.values(value).every(isScalar)
}

/** Copy a bounded sequence, so later changes made by the caller cannot reach the exercise. */
export function parseSequence(value: unknown): ExerciseRecord[] {
  requireThat(
    arrayOf(value, isExerciseRecord) && value.length > 0 && value.length <= maxSequenceSteps,
    'Expected 1 to ' + maxSequenceSteps + ' flat steps',
  )
  return value.map((step) => ({ ...step }))
}

async function readBody(request: IncomingMessage) {
  const source: AsyncIterable<Buffer> = request
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of source) {
    size += chunk.length
    requireThat(size <= maxBodyBytes, 'Request too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function send(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  response.end(JSON.stringify(body))
}

function describe(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

function answer(input: string, run: Simulator): { status: number; body: unknown } {
  let steps: ExerciseRecord[]
  try {
    steps = parseSequence(JSON.parse(input))
  } catch {
    return { status: 400, body: { error: 'Invalid sequence' } }
  }
  try {
    const result: unknown = run(steps)
    if (isExerciseRecord(result)) return { status: 200, body: result }
    return { status: 500, body: { error: 'The simulator must return a flat record' } }
  } catch (error) {
    return { status: 422, body: { error: describe(error) } }
  }
}

/** A page from another origin cannot send this content type without a refused preflight. */
function isLocalCall({ headers, socket }: IncomingMessage) {
  return (
    headers.host === host + ':' + socket.localPort &&
    headers['content-type']?.split(';')[0]?.trim() === 'application/json'
  )
}

async function handle(request: IncomingMessage, response: ServerResponse, run: Simulator) {
  const { method, url } = request
  if (method === 'GET' && url === '/') {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    response.end(landingPage)
    return
  }
  if (method !== 'POST' || url !== '/exercise') {
    send(response, 404, { error: 'Unknown operation' })
    return
  }
  if (!isLocalCall(request)) {
    send(response, 403, { error: 'Local JSON calls only' })
    return
  }
  const { status, body } = answer(await readBody(request), run)
  send(response, status, body)
}

/** Serve the simulator on an ephemeral loopback port until `close` is called. */
export async function openExercise(run: Simulator) {
  requireThat(typeof run === 'function', 'Expected a simulator')
  const server = createServer((request, response) => {
    handle(request, response, run).catch(() => response.destroy())
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, host, resolve)
  })
  const address = server.address()
  requireThat(address && typeof address === 'object', 'Expected a listening TCP server')
  return {
    url: 'http://' + host + ':' + address.port,
    close() {
      return new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()))
        server.closeAllConnections()
      })
    },
  }
}
