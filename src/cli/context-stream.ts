import type { Writable } from 'node:stream'

import { hasErrorCode, isRecord } from '../core/shared/assertions.js'
import { runWorkspaceCommand } from './workspace.js'

const maxLineBytes = 4096
const maxRequests = 1000
const newlineByte = 0x0a
const carriageReturnByte = 0x0d

/** Yield each input line, or null for a line over the limit, whose bytes are not retained. */
async function* boundedLines(input: AsyncIterable<Uint8Array>) {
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

function batchInput(line: Uint8Array) {
  try {
    // A decoder per line keeps a decoding failure from affecting later requests.
    const text = new TextDecoder('utf-8', { fatal: true }).decode(line)
    const request: unknown = JSON.parse(text)
    if (!isRecord(request) || Object.keys(request).length !== 1) return undefined
    const batch = request.batch
    return typeof batch === 'string' || isRecord(batch) ? batch : undefined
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

async function respond(root: string, line: Uint8Array | null) {
  if (line === null) return failure('Batch request too long')
  const input = batchInput(line)
  if (input === undefined) return failure('Invalid batch request')
  try {
    const result = await runWorkspaceCommand(root, 'context', '--batch', input)
    return { succeeded: true, body: JSON.stringify(result) }
  } catch (error) {
    // Filesystem and JSON errors can contain private paths or pieces of session data.
    if (hasErrorCode(error, 'EEXIST')) return failure('Session busy')
    if (error instanceof Error && publicErrors.has(error.message)) return failure(error.message)
    return failure('Batch request failed')
  }
}

function writeLine(output: Writable, body: string) {
  return new Promise<void>((resolve, reject) => {
    output.write(body + '\n', (error) => (error ? reject(error) : resolve()))
  })
}

/**
 * Answer one literal batch request per input line with one output line, in order.
 * Each request is validated again by the workspace command, so nothing is cached between lines.
 * Resolves false when any line failed and rejects when the input or output stream fails.
 */
export async function streamContext(
  root: string,
  input: AsyncIterable<Uint8Array>,
  output: Writable,
): Promise<boolean> {
  // The write callback reports the failure. Scope the error listener to this invocation.
  const handled = () => undefined
  output.on('error', handled)
  try {
    return await processLines(root, input, output)
  } finally {
    output.off('error', handled)
  }
}

async function processLines(root: string, input: AsyncIterable<Uint8Array>, output: Writable) {
  let requests = 0
  let succeeded = true
  for await (const line of boundedLines(input)) {
    requests += 1
    if (requests > maxRequests) {
      await writeLine(output, failure('Batch request limit reached').body)
      return false
    }
    const response = await respond(root, line)
    succeeded &&= response.succeeded
    await writeLine(output, response.body)
  }
  return succeeded
}
