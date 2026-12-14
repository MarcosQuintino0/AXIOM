import { EventEmitter, once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'

import type { APIRequestContext, APIResponse, Request, Route } from 'playwright'

type WaitState = 'matched' | 'holding' | 'completed'
type RuleState = 'armed' | WaitState | 'released' | 'error'
type RuleEffect = { effect: 'delay'; ms: number } | { effect: 'hold' | 'abort' }
type NetworkRule = RuleEffect & {
  name: string
  url: URL
  events: EventEmitter
  reached: Set<RuleState>
  state: RuleState
  status?: number
  error?: string
}

interface NetworkControlOptions {
  resolveUrl: (input: unknown) => URL
  remaining: () => number
  log: (type: string, message: string) => void
  canRedirect: (response: APIResponse, url: URL) => boolean
  openRequestClient: () => Promise<APIRequestContext>
}

interface NetworkArmInput {
  rule?: unknown
  url?: unknown
  effect?: unknown
  ms?: unknown
}

type NetworkWaitInput = { rule?: unknown; state?: unknown }

function ruleEffect(
  { effect, ms }: NetworkArmInput,
  remaining: NetworkControlOptions['remaining'],
): RuleEffect {
  if (effect !== 'delay' && effect !== 'hold' && effect !== 'abort')
    throw new Error('Unsupported network effect')
  if (effect !== 'delay') {
    if (ms !== undefined) throw new Error('network.ms is only available for delay')
    return { effect }
  }
  if (typeof ms !== 'number' || !Number.isInteger(ms) || ms < 1 || ms > 4000 || ms >= remaining()) {
    throw new Error('network.ms must be between 1 and 4000 and within the remaining budget')
  }
  return { effect, ms }
}

// The URL index is consumed on the first match. The name index survives until
// the end of the session so callers can wait on states reached in earlier steps.
class RuleBook {
  private readonly armed = new Map<string, NetworkRule>()
  private readonly rules = new Map<string, NetworkRule>()
  private readonly options: NetworkControlOptions

  constructor(options: NetworkControlOptions) {
    this.options = options
  }

  arm(input: NetworkArmInput) {
    const name = input.rule
    if (typeof name !== 'string' || !/^[\w-]{1,40}$/.test(name)) {
      throw new Error('network.rule must be 1 to 40 letters, digits, underscores, or hyphens')
    }
    if (this.rules.has(name)) throw new Error(`Network rule already defined: ${name}`)
    const timing = ruleEffect(input, this.options.remaining)
    const url = this.options.resolveUrl(input.url)
    if (url.hash) throw new Error('Network rule URL cannot contain a fragment')
    if (this.armed.has(url.href)) throw new Error('A network rule is already armed for this URL')
    const rule: NetworkRule = {
      name,
      url,
      ...timing,
      events: new EventEmitter(),
      reached: new Set(),
      state: 'armed',
    }
    this.rules.set(name, rule)
    this.armed.set(url.href, rule)
    this.record(rule, 'armed')
  }

  find(name: unknown) {
    const rule = typeof name === 'string' ? this.rules.get(name) : undefined
    if (!rule) throw new Error(`Unknown network rule: ${name}`)
    return rule
  }

  match(request: Request) {
    if (request.method() !== 'GET' || !['fetch', 'xhr'].includes(request.resourceType())) return
    const url = request.url()
    const rule = this.armed.get(url)
    if (rule) {
      this.armed.delete(url)
      this.record(rule, 'matched')
    }
    return rule
  }

  record(rule: NetworkRule, state: RuleState) {
    rule.state = state
    rule.reached.add(state)
    rule.events.emit('updated')
    this.options.log(
      `network-${state}`,
      `${rule.name} ${rule.effect} GET ${rule.url.origin}${rule.url.pathname}`,
    )
  }

  release(name: unknown) {
    const rule = this.find(name)
    if (rule.effect !== 'hold' || rule.state !== 'holding' || !rule.events.emit('release')) {
      throw new Error(`Network rule ${name} is not holding a response`)
    }
    this.record(rule, 'released')
  }

  verifyCompleted() {
    for (const rule of this.rules.values()) {
      if (rule.state === 'completed') continue
      const detail = rule.error ? `: ${rule.error}` : ` (state: ${rule.state})`
      throw new Error(`Network rule ${rule.name} did not complete${detail}`)
    }
  }
}

async function waitForRule(
  book: RuleBook,
  { rule: input, state = 'completed' }: NetworkWaitInput,
  timeout: number,
) {
  if (state !== 'matched' && state !== 'holding' && state !== 'completed')
    throw new Error('Unsupported network wait state')
  const rule = book.find(input)
  const { name } = rule
  if (state === 'holding' && rule.effect === 'abort')
    throw new Error('An aborted request has no holding state')
  const signal = AbortSignal.timeout(timeout)
  while (!rule.reached.has(state) && !rule.error) {
    await once(rule.events, 'updated', { signal }).catch(() => {
      throw new Error(`Network rule ${name} did not reach ${state} within the step budget`)
    })
  }
  if (rule.error) throw new Error(`Network rule ${name} failed: ${rule.error}`)
  return {
    rule: name,
    url: rule.url.href,
    method: 'GET',
    effect: rule.effect,
    state,
    status: rule.status,
  }
}

interface Session {
  options: NetworkControlOptions
  book: RuleBook
  stopping: AbortSignal
}

async function applyTiming(rule: NetworkRule, { book, options, stopping }: Session) {
  if (rule.effect === 'hold') {
    // Subscribe before publishing the state so an immediate release is never missed.
    const resume = once(rule.events, 'release', {
      signal: AbortSignal.any([stopping, AbortSignal.timeout(options.remaining())]),
    })
    book.record(rule, 'holding')
    await resume
  } else if (rule.effect === 'delay') {
    book.record(rule, 'holding')
    if (rule.ms >= options.remaining())
      throw new Error('Experiment time budget exhausted during response delay')
    await delay(rule.ms, undefined, { signal: stopping })
  }
}

async function deliver(
  { route, request }: { route: Route; request: Request },
  rule: NetworkRule,
  client: APIRequestContext,
  session: Session,
) {
  const { remaining, canRedirect } = session.options
  const headers = await request.allHeaders()
  const response = await client.get(rule.url.href, {
    headers,
    maxRedirects: 0,
    timeout: Math.min(remaining(), 4500),
  })
  if (!canRedirect(response, rule.url))
    throw new Error('Controlled response redirects outside the origin')
  rule.status = response.status()
  await applyTiming(rule, session)
  remaining()
  await route.fulfill({ response })
}

async function intercept(route: Route, session: Session) {
  const { book, options } = session
  const request = route.request()
  const rule = book.match(request)
  if (!rule) return false
  let client: APIRequestContext | undefined
  try {
    if (rule.effect === 'abort') {
      await route.abort('failed')
    } else {
      client = await options.openRequestClient()
      await deliver({ route, request }, rule, client, session)
    }
    book.record(rule, 'completed')
  } catch (error) {
    rule.error = (error instanceof Error ? error.message : String(error)).split('\n', 1)[0] ?? ''
    book.record(rule, 'error')
    // The route may already be closed. Keep the first failure available to the waiter.
    await route.abort('failed').catch(() => undefined)
  } finally {
    await client?.dispose().catch(() => undefined)
  }
  return true
}

/** Coordinate one-shot network controls and keep rule state private to the browser session. */
export function createNetworkControls(options: NetworkControlOptions) {
  const book = new RuleBook(options)
  const stopping = new AbortController()
  const session: Session = { book, options, stopping: stopping.signal }
  let offline = false
  return {
    arm: (input: NetworkArmInput) => book.arm(input),
    intercept: async (route: Route) => (offline ? false : intercept(route, session)),
    wait: (input: NetworkWaitInput, timeout: number) => waitForRule(book, input, timeout),
    release: (name: unknown) => book.release(name),
    setOffline(enabled: boolean) {
      offline = enabled
    },
    verifyCompleted: () => book.verifyCompleted(),
    dispose: () => stopping.abort(),
  }
}
