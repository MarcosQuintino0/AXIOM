import { EventEmitter, once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'

import type { APIRequestContext, APIResponse, Route } from 'playwright'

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

/** Coordinates one-shot response controls and tracks the states each rule reached. */

/** Track the lifecycle of network actions for one browser session. */
export function createNetworkControls({
  resolveUrl,
  remaining,
  log,
  canRedirect,
  openRequestClient,
}: NetworkControlOptions) {
  const armed = new Map<string, NetworkRule>()
  const rules = new Map<string, NetworkRule>()
  const stopping = new AbortController()
  let offline = false

  function record(rule: NetworkRule, state: RuleState) {
    rule.state = state
    rule.reached.add(state)
    rule.events.emit('updated')
    log(
      `network-${state}`,
      `${rule.name} ${rule.effect} GET ${rule.url.origin}${rule.url.pathname}`,
    )
  }

  function getRule(name: unknown) {
    const rule = typeof name === 'string' ? rules.get(name) : undefined
    if (!rule) throw new Error(`Unknown network rule: ${name}`)
    return rule
  }

  function arm({ rule: name, url: input, effect, ms }: NetworkArmInput) {
    if (typeof name !== 'string' || !/^[\w-]{1,40}$/.test(name)) {
      throw new Error('network.rule must be 1 to 40 letters, digits, underscores, or hyphens')
    }
    if (rules.has(name)) throw new Error(`Network rule already defined: ${name}`)
    if (effect !== 'delay' && effect !== 'hold' && effect !== 'abort')
      throw new Error('Unsupported network effect')
    let timing: RuleEffect
    if (effect === 'delay') {
      if (
        typeof ms !== 'number' ||
        !Number.isInteger(ms) ||
        ms < 1 ||
        ms > 4000 ||
        ms >= remaining()
      ) {
        throw new Error('network.ms must be between 1 and 4000 and within the remaining budget')
      }
      timing = { effect, ms }
    } else {
      if (ms !== undefined) throw new Error('network.ms is only available for delay')
      timing = { effect }
    }
    const url = resolveUrl(input)
    if (url.hash) throw new Error('Network rule URL cannot contain a fragment')
    if (armed.has(url.href)) throw new Error('A network rule is already armed for this URL')
    const rule: NetworkRule = {
      name,
      url,
      ...timing,
      events: new EventEmitter(),
      reached: new Set(),
      state: 'armed',
    }
    rules.set(name, rule)
    armed.set(url.href, rule)
    record(rule, 'armed')
  }

  async function intercept(route: Route) {
    const request = route.request()
    if (
      offline ||
      request.method() !== 'GET' ||
      !['fetch', 'xhr'].includes(request.resourceType())
    ) {
      return false
    }
    const rule = armed.get(request.url())
    if (!rule) return false
    armed.delete(request.url())
    record(rule, 'matched')

    let client: APIRequestContext | undefined
    try {
      if (rule.effect === 'abort') {
        await route.abort('failed')
      } else {
        client = await openRequestClient()
        const headers = await request.allHeaders()
        const response = await client.get(rule.url.href, {
          headers,
          maxRedirects: 0,
          timeout: Math.min(remaining(), 4500),
        })
        if (!canRedirect(response, rule.url))
          throw new Error('Controlled response redirects outside the origin')
        rule.status = response.status()
        if (rule.effect === 'hold') {
          const resume = once(rule.events, 'release', {
            signal: AbortSignal.any([stopping.signal, AbortSignal.timeout(remaining())]),
          })
          record(rule, 'holding')
          await resume
        } else if (rule.effect === 'delay') {
          record(rule, 'holding')
          if (rule.ms >= remaining())
            throw new Error('Experiment time budget exhausted during response delay')
          await delay(rule.ms, undefined, { signal: stopping.signal })
        }
        remaining()
        await route.fulfill({ response })
      }
      record(rule, 'completed')
    } catch (error) {
      rule.error = (error instanceof Error ? error.message : String(error)).split('\n', 1)[0] ?? ''
      record(rule, 'error')
      await route.abort('failed').catch(() => {})
    } finally {
      await client?.dispose().catch(() => {})
    }
    return true
  }

  async function wait(
    { rule: input, state = 'completed' }: { rule?: unknown; state?: unknown },
    timeout: number,
  ) {
    if (state !== 'matched' && state !== 'holding' && state !== 'completed')
      throw new Error('Unsupported network wait state')
    const rule = getRule(input)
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

  return {
    arm,
    intercept,
    wait,
    release(name: unknown) {
      const rule = getRule(name)
      if (rule.effect !== 'hold' || rule.state !== 'holding' || !rule.events.emit('release')) {
        throw new Error(`Network rule ${name} is not holding a response`)
      }
      record(rule, 'released')
    },
    setOffline(enabled: boolean) {
      offline = enabled
    },
    verifyCompleted() {
      for (const rule of rules.values()) {
        if (rule.state !== 'completed') {
          const detail = rule.error ? `: ${rule.error}` : ` (state: ${rule.state})`
          throw new Error(`Network rule ${rule.name} did not complete${detail}`)
        }
      }
    },
    dispose() {
      stopping.abort()
    },
  }
}
