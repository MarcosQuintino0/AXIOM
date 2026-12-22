import type { Writable } from 'node:stream'

import { hasErrorCode, isRecord } from '../core/shared/assertions.js'
import type { RunContext } from '../core/types.js'
import { dispatchWorkspace } from './workspace.js'

const maxLineBytes = 4096
const maxRequests = 1000
const newlineByte = 0x0a
const carriageReturnByte = 0x0d

/** Yield each input line, or null for a line over the limit, whose bytes are not retained. */
export async function* boundedLines(input: AsyncIterable<Uint8Array>) {
  let parts: Buffer[] = []
  let size = 0
  for await (const chunk of input) {
    let start = 0
    while (start < chunk.length) {
      const newline = chunk.indexOf(newlineByte, start)
      const end = newline < 0 ? chunk.length : newline
      size += end - start
      // One extra byte leaves room for the carriage return of a CRLF terminator.
      appendPart(parts, size, chunk.subarray(start, end))
      if (newline >= 0) {
        yield completeLine(parts, size)
        parts = []
        size = 0
      }
      start = end + 1
    }
  }
  if (size) yield completeLine(parts, size)
}

function appendPart(parts: Buffer[], size: number, part: Uint8Array) {
  if (size <= maxLineBytes + 1) parts.push(Buffer.from(part))
  else parts.length = 0
}

function completeLine(parts: Buffer[], size: number) {
  if (size > maxLineBytes + 1) return null
  const bytes = Buffer.concat(parts)
  const line = bytes.at(-1) === carriageReturnByte ? bytes.subarray(0, -1) : bytes
  return line.length > maxLineBytes ? null : line
}

function requestInput(line: Uint8Array) {
  try {
    // A decoder per line keeps a decoding failure from affecting later requests.
    const text = new TextDecoder('utf-8', { fatal: true }).decode(line)
    const request: unknown = JSON.parse(text)
    return isRecord(request) ? request : undefined
  } catch {
    // Decoder and parser errors might otherwise echo private input.
    return undefined
  }
}

function failure(message: string) {
  return { succeeded: false, body: JSON.stringify({ error: message }) }
}

const publicErrors = new Set([
  'Expected a local batch JSON file',
  'Cannot read batch JSON',
  'invalid-source-batch',
  'Missão mudou. Abra uma pasta nova para preservar a rastreabilidade.',
  'Defina environment=lab e authorized=true em uma missão local autorizada',
])

type Mode = 'batch' | 'sources'
type Operation = readonly [string, string, (string | Record<string, unknown>)?]

function mixedRoute(input: Record<string, unknown>): Operation | undefined {
  const keys = Object.keys(input)
  if (keys.length === 1 && Array.isArray(input.terms)) return ['context', '--batch', input]
  if (
    keys.length === 1 &&
    typeof input.query === 'string' &&
    input.query.trim() &&
    input.query !== '--batch'
  )
    return ['context', input.query]
  return readRoute(input)
}

function readRoute(input: Record<string, unknown>): Operation | undefined {
  if (
    typeof input.file !== 'string' ||
    !Object.keys(input).every((key) => key === 'file' || key === 'line')
  )
    return undefined
  const start = input.line === undefined ? 1 : input.line
  if (typeof start === 'number' && Number.isSafeInteger(start) && start > 0)
    return ['read', input.file, String(start)]
  return undefined
}

function route(input: Record<string, unknown>, mode: Mode): Operation | undefined {
  if (mode === 'sources') return mixedRoute(input)
  const batch = input.batch
  if (Object.keys(input).length === 1 && (typeof batch === 'string' || isRecord(batch)))
    return ['context', '--batch', batch]
  return undefined
}

function bindSession() {
  let identity: string | undefined
  return ({ state }: RunContext) => {
    const current = JSON.stringify([state.id, state.missionHash])
    identity ??= current
    if (identity !== current) throw new Error('Session changed')
  }
}

async function respond(
  root: string,
  line: Uint8Array | null,
  mode: Mode,
  check?: (context: RunContext) => void,
) {
  if (line === null) return failure('Batch request too long')
  const input = requestInput(line)
  const operation = input && route(input, mode)
  if (!operation) return failure('Invalid batch request')
  try {
    const result = await dispatchWorkspace(root, operation, check)
    return { succeeded: true, body: JSON.stringify(result) }
  } catch (error) {
    // Filesystem and JSON errors can contain private paths or pieces of session data.
    if (hasErrorCode(error, 'EEXIST')) return failure('Session busy')
    if (error instanceof Error && publicErrors.has(error.message)) return failure(error.message)
    return failure('Batch request failed')
  }
}

/** Wait for the response to be written before processing another command. */
export function writeLine(output: Writable, body: string) {
  return new Promise<void>((resolve, reject) => {
    output.write(body + '\n', (error) => (error ? reject(error) : resolve()))
  })
}

/**
 * Answer one request per input line with one output line, in order.
 * Each request is validated again by the workspace command, without caching answers or permissions.
 * Resolves false when any line failed and rejects when the input or output stream fails.
 */
export async function streamContext(
  root: string,
  input: AsyncIterable<Uint8Array>,
  output: Writable,
  mode: Mode = 'batch',
): Promise<boolean> {
  // The write callback reports the failure. Scope the error listener to this invocation.
  const handled = () => undefined
  output.on('error', handled)
  try {
    return await processLines(root, input, output, mode)
  } finally {
    output.off('error', handled)
  }
}

async function processLines(
  root: string,
  input: AsyncIterable<Uint8Array>,
  output: Writable,
  mode: Mode,
) {
  const check = mode === 'sources' ? bindSession() : undefined
  let requests = 0
  let succeeded = true
  for await (const line of boundedLines(input)) {
    requests += 1
    if (requests > maxRequests) {
      await writeLine(output, failure('Batch request limit reached').body)
      return false
    }
    const response = await respond(root, line, mode, check)
    succeeded &&= response.succeeded
    await writeLine(output, response.body)
  }
  return succeeded
}
