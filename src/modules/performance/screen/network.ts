import type { CDPSession } from 'playwright'

import { matchesApi } from '../requests.js'

/** One call of the API, timed like the Time column of DevTools. */
export interface ApiCall {
  url: string
  status: number
  tempo_ms: number
}

interface Pending {
  url: string
  status?: number
  /** Seconds on the browser monotonic clock, the same used by `loadingFinished`. */
  start?: number
}

/**
 * Watch the calls of one API in a page. `reset` forgets everything seen; `next` waits for the
 * first call started after it to finish.
 */
export async function watchApi(session: CDPSession, api: string) {
  const calls = new Map<string, Pending>()
  let settle: ((result: ApiCall | string) => void) | undefined
  let result: ApiCall | string | undefined
  const done = (value: ApiCall | string) => {
    result ??= value
    settle?.(result)
  }
  session.on('Network.requestWillBeSent', ({ requestId, request }) => {
    const probe = { metodo: request.method, caminho: new URL(request.url).pathname }
    if (calls.has(requestId) || matchesApi(probe, api)) calls.set(requestId, { url: request.url })
  })
  session.on('Network.responseReceived', ({ requestId, response }) => {
    const call = calls.get(requestId)
    if (!call) return
    call.status = response.status
    if (response.timing) call.start = response.timing.requestTime
  })
  session.on('Network.loadingFinished', ({ requestId, timestamp }) => {
    const call = calls.get(requestId)
    if (!call) return
    if (call.status === undefined || call.start === undefined)
      return done('o navegador não mediu o tempo da chamada (resposta veio de cache?)')
    const elapsed = Math.round((timestamp - call.start) * 1000)
    done({ url: call.url, status: call.status, tempo_ms: elapsed })
  })
  session.on('Network.loadingFailed', ({ requestId, errorText }) => {
    if (calls.has(requestId)) done('a chamada da API falhou no navegador: ' + errorText)
  })
  await session.send('Network.enable')
  await session.send('Network.setCacheDisabled', { cacheDisabled: true })
  return {
    reset() {
      calls.clear()
      result = undefined
    },
    async next(timeout: number): Promise<ApiCall> {
      let timer: NodeJS.Timeout | undefined
      const late = `a tela não chamou "${api}" (ou a resposta não terminou)`
      const value = await new Promise<ApiCall | string>((resolve) => {
        settle = resolve
        if (result) resolve(result)
        timer = setTimeout(resolve, timeout, late)
      })
      clearTimeout(timer)
      if (typeof value === 'string') throw new Error(value)
      return value
    },
  }
}
