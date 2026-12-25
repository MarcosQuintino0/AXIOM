import { isLoopback } from '../shared/mission.js'
import { looksLikeProduction } from './environment.js'
import { isOwnOrigin, mayWrite, type Targets } from './origins.js'

/**
 * The rules of what a screen may send, shared by every browser guard: the one that intercepts
 * through Playwright and the one that intercepts through the DevTools protocol.
 */

export const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/** One request the browser is about to send. */
export interface Asked {
  method: string
  url: URL
  /** Its answer can end up on the screen as data: a document, XHR or fetch. */
  data: boolean
  /** A top level navigation away from the screen origin. */
  leaves: boolean
}

export interface Verdict {
  refuse: boolean
  /** Why the screen can no longer become evidence. */
  problem?: string
}

/** Path alone on the own origins, origin and path elsewhere. */
export function label(method: string, url: URL, targets: Targets): string {
  return `${method} ${isOwnOrigin(url, targets) ? '' : url.origin}${url.pathname}`
}

/** Whether a request must not be sent. */
export function judge(asked: Asked, targets: Targets): Verdict {
  const { method, url } = asked
  if (targets.local && !isLoopback(url.hostname)) return { refuse: true }
  if (!targets.local && asked.data && looksLikeProduction(url.hostname))
    return {
      refuse: true,
      problem: `A tela chama ${url.origin}, que indica produção: a chamada foi abortada`,
    }
  if (asked.leaves) return { refuse: true }
  return { refuse: !READ_METHODS.has(method) && !mayWrite(method, url, targets) }
}

/** Why a redirect from one address to the other spoils the picture, or undefined when it stays. */
export function redirectProblem(from: string, to: string, targets: Targets): string | undefined {
  const target = new URL(to)
  if (target.origin === new URL(from).origin || isOwnOrigin(target, targets)) return undefined
  return `A tela ou uma chamada foi redirecionada para outra origem (${target.origin})`
}
