import { EventEmitter, once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'

export function createNetworkControls({ resolveUrl, remaining, log, canRedirect, openRequestClient }) {
  const armed = new Map()
  const rules = new Map()
  const stopping = new AbortController()
  let offline = false

  function record(rule, state) {
    rule.state = state
    rule.reached.add(state)
    rule.events.emit('updated')
    log(`network-${state}`, `${rule.name} ${rule.effect} GET ${rule.url.origin}${rule.url.pathname}`)
  }

  function getRule(name) {
    const rule = rules.get(name)
    if (!rule) throw new Error(`Unknown network rule: ${name}`)
    return rule
  }

  function arm({ rule: name, url: input, effect, ms }) {
    if (typeof name !== 'string' || !/^[\w-]{1,40}$/.test(name)) {
      throw new Error('network.rule must be 1 to 40 letters, digits, underscores, or hyphens')
    }
    if (rules.has(name)) throw new Error(`Network rule already defined: ${name}`)
    if (!['delay', 'hold', 'abort'].includes(effect)) throw new Error('Unsupported network effect')
    if (effect === 'delay') {
      if (!Number.isInteger(ms) || ms < 1 || ms > 4000 || ms >= remaining()) {
        throw new Error('network.ms must be between 1 and 4000 and within the remaining budget')
      }
    } else if (ms !== undefined) throw new Error('network.ms is only available for delay')
    const url = resolveUrl(input)
    if (url.hash) throw new Error('Network rule URL cannot contain a fragment')
    if (armed.has(url.href)) throw new Error('A network rule is already armed for this URL')
    const rule = { name, url, effect, ms, events: new EventEmitter(), reached: new Set() }
    rules.set(name, rule)
    armed.set(url.href, rule)
    record(rule, 'armed')
  }

  async function intercept(route) {
    const request = route.request()
    if (offline || request.method() !== 'GET' || !['fetch', 'xhr'].includes(request.resourceType())) {
      return false
    }
    const rule = armed.get(request.url())
    if (!rule) return false
    armed.delete(request.url())
    record(rule, 'matched')

    let client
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
        if (!canRedirect(response, rule.url)) throw new Error('Controlled response redirects outside the origin')
        rule.status = response.status()
        if (rule.effect === 'hold') {
          const resume = once(rule.events, 'release', {
            signal: AbortSignal.any([stopping.signal, AbortSignal.timeout(remaining())]),
          })
          record(rule, 'holding')
          await resume
        } else {
          record(rule, 'holding')
          if (rule.ms >= remaining()) throw new Error('Experiment time budget exhausted during response delay')
          await delay(rule.ms, undefined, { signal: stopping.signal })
        }
        remaining()
        await route.fulfill({ response })
      }
      record(rule, 'completed')
    } catch (error) {
      rule.error = String(error.message).split('\n', 1)[0]
      record(rule, 'error')
      await route.abort('failed').catch(() => {})
    } finally {
      await client?.dispose().catch(() => {})
    }
    return true
  }

  async function wait({ rule: name, state = 'completed' }, timeout) {
    if (!['matched', 'holding', 'completed'].includes(state)) throw new Error('Unsupported network wait state')
    const rule = getRule(name)
    if (state === 'holding' && rule.effect === 'abort') throw new Error('An aborted request has no holding state')
    const signal = AbortSignal.timeout(timeout)
    while (!rule.reached.has(state) && !rule.error) {
      await once(rule.events, 'updated', { signal }).catch(() => {
        throw new Error(`Network rule ${name} did not reach ${state} within the step budget`)
      })
    }
    if (rule.error) throw new Error(`Network rule ${name} failed: ${rule.error}`)
    return { rule: name, url: rule.url.href, method: 'GET', effect: rule.effect, state, status: rule.status }
  }

  return {
    arm,
    intercept,
    wait,
    release(name) {
      const rule = getRule(name)
      if (rule.effect !== 'hold' || rule.state !== 'holding' || !rule.events.emit('release')) {
        throw new Error(`Network rule ${name} is not holding a response`)
      }
      record(rule, 'released')
    },
    setOffline(enabled) {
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
