/** Minimal HTTP client for the local backend. Redirects are never followed. */
export interface HttpResult {
  status: number
  body: string
  contentType: string
}

export interface HttpRequest {
  url: string
  method?: string
  token?: string
  headers?: Readonly<Record<string, string>>
  body?: unknown
  timeoutMs?: number
}

/** One request with a hard timeout. Network failures throw with the URL path only. */
export async function request(input: HttpRequest): Promise<HttpResult> {
  // Reading plans pauses this process for seconds, and the backend closes the idle connection: the
  // next call would fail on it. A new connection for each call avoids that.
  const headers: Record<string, string> = {
    accept: 'application/json',
    ...input.headers,
    connection: 'close',
  }
  if (input.token) headers.authorization = `Bearer ${input.token}`
  if (input.body !== undefined) headers['content-type'] = 'application/json'
  try {
    const response = await fetch(input.url, {
      method: input.method ?? 'GET',
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(input.timeoutMs ?? 30_000),
      ...(input.body === undefined ? {} : { body: JSON.stringify(input.body) }),
    })
    return {
      status: response.status,
      body: await response.text(),
      contentType: response.headers.get('content-type') ?? '',
    }
  } catch (error) {
    const late = error instanceof Error && error.name === 'TimeoutError'
    const reason = late ? `: sem resposta em ${(input.timeoutMs ?? 30_000) / 1000} segundos` : ''
    throw new Error(`Falha ao chamar ${new URL(input.url).pathname}${reason}`, { cause: error })
  }
}

/** True when anything answers HTTP on the address, whatever the status. */
export async function responds(url: string): Promise<boolean> {
  try {
    await request({ url, timeoutMs: 2_000 })
    return true
  } catch {
    return false
  }
}
