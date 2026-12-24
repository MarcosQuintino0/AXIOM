import type { CDPSession } from 'playwright'

import { isOwnOrigin, type Targets } from './origins.js'
import { judge, label, READ_METHODS, redirectProblem, type Verdict } from './rules.js'

/**
 * Read-only guard on the browser target of the DevTools protocol. It does not touch the HTTP
 * cache, unlike Playwright interception, so it is the one used while measuring. Only types that
 * can write or move the page are paused: scripts, styles and images are not, and other hosts do
 * not resolve on a local screen. It fails closed: anything it cannot judge spoils the run.
 */

/** Resource types Fetch accepts that can carry a write. */
const WRITE_TYPES = [
  'Document',
  'XHR',
  'Fetch',
  'Ping',
  'EventSource',
  'CSPViolationReport',
  'Other',
] as const

const DATA_TYPES = new Set(['Document', 'XHR', 'Fetch'])
const LOST = 'A trava de leitura do navegador caiu no meio da medição'

interface Paused {
  requestId: string
  request: { url: string; method: string }
  frameId: string
  resourceType: string
  redirectedRequestId?: string
}

export type GuardSession = Pick<CDPSession, 'send' | 'on'>

export interface CdpGuard {
  /** Refused requests, without their query. */
  blocked: Set<string>
  /** Why this run can no longer become evidence. */
  problems: Set<string>
  /** Records a problem when the guard session no longer answers. */
  check: () => Promise<void>
}

type Seen = Map<string, { url: string; method: string }>

/** The main frame of a page has the ID of its target. */
async function isTopLevel(session: GuardSession, frameId: string): Promise<boolean> {
  const { targetInfos } = await session.send('Target.getTargets')
  return targetInfos.some((target) => target.type === 'page' && target.targetId === frameId)
}

/** A permitted write must not be replayed elsewhere by a redirect. */
function redirected(event: Paused, seen: Seen, targets: Targets): Verdict | undefined {
  const previous = seen.get(event.redirectedRequestId ?? '')
  if (!previous) return undefined
  const to = new URL(event.request.url)
  const wrote = !READ_METHODS.has(previous.method)
  const resent = !READ_METHODS.has(event.request.method)
  if (resent || (wrote && to.origin !== new URL(previous.url).origin && !isOwnOrigin(to, targets)))
    return { refuse: true }
  const problem = DATA_TYPES.has(event.resourceType)
    ? redirectProblem(previous.url, to.href, targets)
    : undefined
  return problem ? { refuse: false, problem } : undefined
}

async function verdictOf(
  session: GuardSession,
  event: Paused,
  targets: Targets,
  seen: Seen,
): Promise<Verdict> {
  const url = new URL(event.request.url)
  const hop = redirected(event, seen, targets)
  if (hop?.refuse) return hop
  const leaves =
    event.resourceType === 'Document' &&
    url.origin !== targets.origem &&
    url.protocol !== 'about:' &&
    (await isTopLevel(session, event.frameId))
  const verdict = judge(
    { method: event.request.method, url, data: DATA_TYPES.has(event.resourceType), leaves },
    targets,
  )
  const problem = verdict.problem ?? hop?.problem
  return { refuse: verdict.refuse, ...(problem ? { problem } : {}) }
}

/** Answer one paused request. A request that is already gone needs no answer. */
async function answer(
  session: GuardSession,
  requestId: string,
  refuse: boolean,
  guard: CdpGuard,
): Promise<void> {
  try {
    if (refuse)
      await session.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' })
    else await session.send('Fetch.continueRequest', { requestId })
  } catch (error) {
    if (!/Invalid InterceptionId/i.test(String(error))) guard.problems.add(LOST)
  }
}

/** Intercept every request of the browser that could write, before any page exists. */
export async function guardBrowser(session: GuardSession, targets: Targets): Promise<CdpGuard> {
  const seen: Seen = new Map()
  const guard: CdpGuard = {
    blocked: new Set(),
    problems: new Set(),
    async check() {
      await session.send('Browser.getVersion').catch(() => guard.problems.add(LOST))
    },
  }
  const handle = async (event: Paused) => {
    const { requestId, request } = event
    let verdict: Verdict
    try {
      verdict = await verdictOf(session, event, targets, seen)
      if (verdict.refuse) guard.blocked.add(label(request.method, new URL(request.url), targets))
    } catch {
      verdict = {
        refuse: true,
        problem: 'A trava de leitura não conseguiu avaliar um pedido da tela',
      }
    }
    if (verdict.problem) guard.problems.add(verdict.problem)
    seen.set(requestId, { url: request.url, method: request.method })
    await answer(session, requestId, verdict.refuse, guard)
  }
  // type rationale: Paused lists only fields the protocol sends with Fetch.requestPaused.
  session.on('Fetch.requestPaused', (event) => void handle(event as Paused))
  // Playwright emits this when the session is detached, on purpose or not.
  // type rationale: Playwright emits 'close' on a session, but its types only list protocol events.
  ;(session.on as (event: 'close', listener: () => void) => void).call(session, 'close', () =>
    guard.problems.add(LOST),
  )
  await session.send('Fetch.enable', {
    patterns: WRITE_TYPES.map((resourceType) => ({ urlPattern: '*', resourceType })),
  })
  return guard
}
