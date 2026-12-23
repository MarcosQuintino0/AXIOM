import type { CDPSession } from 'playwright'

import { apiRule } from './match.js'

/** One call of the API, timed like the Time column of DevTools. */
export interface ApiCall {
  /** The same ID the DevTools list carries on the row of this call. */
  requestId: string
  url: string
  status: number
  tempo_ms: number
}

interface Pending {
  requestId: string
  url: string
  status?: number
  /** Seconds on the browser monotonic clock, the same used by `loadingFinished`. */
  start?: number
}

/** The measured call, or why it has no time. */
function finished(call: Pending, timestamp: number): ApiCall | string {
  if (call.status === undefined || call.start === undefined)
    return 'o navegador não mediu o tempo da chamada (resposta veio de cache?)'
  const elapsed = Math.round((timestamp - call.start) * 1000)
  return { requestId: call.requestId, url: call.url, status: call.status, tempo_ms: elapsed }
}

/** The value `wait` delivers, or `late` after the timeout. */
async function within(
  timeout: number,
  late: string,
  wait: (resolve: (value: ApiCall | string) => void) => void,
): Promise<ApiCall | string> {
  let timer: NodeJS.Timeout | undefined
  const value = await new Promise<ApiCall | string>((resolve) => {
    wait(resolve)
    timer = setTimeout(resolve, timeout, late)
  })
  clearTimeout(timer)
  return value
}

/** Time and close the watched calls as their answers arrive. */
function followAnswers(
  session: CDPSession,
  calls: ReadonlyMap<string, Pending>,
  done: (value: ApiCall | string) => void,
): void {
  session.on('Network.responseReceived', ({ requestId, response }) => {
    const call = calls.get(requestId)
    if (!call) return
    call.status = response.status
    if (response.timing) call.start = response.timing.requestTime
  })
  session.on('Network.loadingFinished', ({ requestId, timestamp }) => {
    const call = calls.get(requestId)
    if (call) done(finished(call, timestamp))
  })
  session.on('Network.loadingFailed', ({ requestId, errorText }) => {
    if (calls.has(requestId)) done('a chamada da API falhou no navegador: ' + errorText)
  })
}

/**
 * Watch the calls of one API in a page. `reset` forgets everything seen; `next` waits for the
 * first call started after it to finish.
 */
export async function watchApi(session: CDPSession, api: string, prefix: string) {
  const { method, pattern } = apiRule(api, prefix)
  const calls = new Map<string, Pending>()
  const listed: string[] = []
  const redirects: { from: string; to: string }[] = []
  let settle: ((result: ApiCall | string) => void) | undefined
  let result: ApiCall | string | undefined
  const done = (value: ApiCall | string) => {
    result ??= value
    settle?.(result)
  }
  session.on('Network.requestWillBeSent', ({ requestId, request }) => {
    const { host, pathname, search } = new URL(request.url)
    const matches = request.method === method && pattern.test(host + pathname + search)
    const previous = calls.get(requestId)
    if (!matches && !previous) return
    if (previous) redirects.push({ from: previous.url, to: request.url })
    calls.set(requestId, { requestId, url: request.url })
    listed.push(request.url)
  })
  followAnswers(session, calls, done)
  await session.send('Network.enable')
  await session.send('Network.setCacheDisabled', { cacheDisabled: true })
  return {
    /** Address of every call the Network panel lists, redirect hops included. */
    listed: (): readonly string[] => listed,
    /** Redirects of those calls, in the order the browser followed them. */
    redirects: (): readonly { from: string; to: string }[] => redirects,
    reset() {
      calls.clear()
      listed.length = 0
      redirects.length = 0
      result = undefined
    },
    async next(timeout: number): Promise<ApiCall> {
      const late = `a tela não chamou "${api}" (ou a resposta não terminou)`
      const value = await within(timeout, late, (resolve) => {
        settle = resolve
        if (result) resolve(result)
      })
      if (typeof value === 'string') throw new Error(value)
      return value
    },
  }
}
