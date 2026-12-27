import { failure } from './link-failure.js'

const timeoutMs = 10_000

export interface Answer {
  ok: boolean
  status: number
  /** Undefined when the body is absent, too large or not JSON. */
  payload: unknown
}
export interface Request {
  url: string
  method: 'GET' | 'POST'
  headers: Record<string, string>
  body?: URLSearchParams
  maxBytes: number
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

async function readBody(response: Response, maxBytes: number, signal: AbortSignal) {
  const reader = response.body?.getReader()
  if (!reader) return undefined
  const release = () => void reader.cancel().catch(() => undefined)
  signal.addEventListener('abort', release, { once: true })
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (!signal.aborted) {
      const { value, done } = await reader.read()
      if (done) return parse(Buffer.concat(chunks, size).toString('utf8'))
      size += value.byteLength
      if (size > maxBytes) return undefined
      chunks.push(value)
    }
    return undefined
  } finally {
    signal.removeEventListener('abort', release)
    release()
  }
}

/** Settles on abort even when the underlying work ignores the signal. */
function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(failure('unavailable')), { once: true })
    work.then(resolve, reject)
  })
}

/** Rejects when the operation was cancelled by a disconnection. */
export function stopIfCancelled(cancelled: AbortSignal): void {
  if (cancelled.aborted) throw failure('cancelled')
}

/**
 * Sends one request, once. The deadline covers the body, and redirects are refused so that
 * credentials never reach another address.
 */
export async function send(
  fetcher: typeof fetch,
  { maxBytes, ...request }: Request,
  cancelled: AbortSignal,
): Promise<Answer> {
  stopIfCancelled(cancelled)
  const deadline = new AbortController()
  const timer = setTimeout(() => deadline.abort(), timeoutMs)
  const signal = AbortSignal.any([cancelled, deadline.signal])
  const work = async (): Promise<Answer> => {
    const { url, ...init } = request
    const response = await fetcher(url, { ...init, redirect: 'error', cache: 'no-store', signal })
    const payload = await readBody(response, maxBytes, signal)
    return { ok: response.ok, status: response.status, payload }
  }
  try {
    return await untilAborted(work(), signal)
  } catch {
    stopIfCancelled(cancelled)
    throw failure('unavailable')
  } finally {
    clearTimeout(timer)
  }
}
