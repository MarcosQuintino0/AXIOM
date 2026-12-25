/** What counts as a healthy backend and why the wait for it gave up. */
import type { PerformanceMission } from '../../../contracts/performance.js'
import { healthUrl } from './mission.js'

/** Probes in a row with the same refusal that end the wait. One probe is sent every 500 ms. */
export const STABLE_REFUSALS = 20

/** A missing route or a refused login does not turn into success by waiting. */
const REFUSALS = [401, 403, 404]

export interface HealthCheck {
  /**
   * True when the status of this probe means healthy; 0 is a probe without an answer. Throws once
   * the same refusal repeats `STABLE_REFUSALS` times.
   */
  check: (status: number) => boolean
  /** Why the wait ran out of time. */
  timedOut: () => string
}

const rule = (expected: number | undefined) =>
  expected === undefined ? 'um status 2xx' : `um status 2xx ou ${expected} (api.saude_status)`

const answered = (status: number) => (status ? `status ${status}` : 'nenhuma resposta')

/** Healthy is any 2xx, or the status declared in `api.saude_status`. */
export function healthCheck(api: PerformanceMission['api']): HealthCheck {
  const url = healthUrl(api)
  const expected = api.saude_status
  let last = 0
  let repeated = 0
  return {
    check: (status) => {
      repeated = status === last ? repeated + 1 : 1
      last = status
      if ((status >= 200 && status < 300) || status === expected) return true
      if (REFUSALS.includes(status) && repeated >= STABLE_REFUSALS)
        throw new Error(
          `O backend respondeu sempre ${status} em ${url}; o esperado é ${rule(expected)}. Aponte api.saude para uma rota pública ou, se o sistema não tiver uma, declare "saude_status": ${status} em api.`,
        )
      return false
    },
    timedOut: () =>
      `O backend não ficou saudável a tempo: ${url} precisa responder ${rule(expected)}, e a última tentativa teve ${answered(last)}.`,
  }
}

/** One line that tells, before anything starts, what the health address must answer. */
export const healthNotice = (api: PerformanceMission['api']): string =>
  `Saúde do backend: GET ${healthUrl(api)} precisa responder ${rule(api.saude_status)}.`
