import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

import { save } from '../../core/persistence/json.js'
import { isRecord, requireThat as check } from '../../core/shared/assertions.js'
import { digest } from '../../core/shared/hash.js'
import type { Mission } from '../../core/types.js'
import { assessEffect, type EffectRule, parseEffectRule } from './effect.js'
import { type EffectSnapshot, isIdentifier, parseSnapshot } from './effect-input.js'
import { fileHash, readVerifiedJson } from './evidence.js'

/** A trusted QA host supplies an independent, authorized projection. Never loaded from JSON. */
export interface EffectObserver {
  operation: string
  observe(request: {
    finding: string
    version: string
    phase: 'before' | 'after'
  }): Promise<unknown>
}

const missing = 'O reteste exige comprovação independente do efeito declarado'

function configuredRule(mission: Mission, finding: string) {
  const rules: unknown = mission.retestEffects
  if (rules === undefined) return undefined
  check(isRecord(rules) && Object.keys(rules).every((key) => /^F[1-9]\d*$/.test(key)), missing)
  if (!Object.hasOwn(rules, finding)) return undefined
  return parseEffectRule(rules[finding])
}

function fingerprint(rule: EffectRule, finding: string) {
  return digest(
    JSON.stringify([finding, rule.source, rule.target, rule.from, rule.to, rule.protected]),
  )
}

// Only equality is required for replay. Keep raw subject values and operation IDs in memory.
function projection(salt: string) {
  const tag = (value: string) => digest(JSON.stringify([salt, value]))
  function snapshot(input: EffectSnapshot) {
    return {
      source: tag(input.source),
      states: input.states.map(({ key, value }) => ({ key: tag(key), value: tag(value) })),
      events: input.events.map(({ key, before, after, operation }) => ({
        key: tag(key),
        before: tag(before),
        after: tag(after),
        operation: tag(operation),
      })),
    }
  }
  function rule(input: EffectRule) {
    return {
      source: tag(input.source),
      target: tag(input.target),
      from: tag(input.from),
      to: tag(input.to),
      protected: input.protected.map(tag),
    }
  }
  return { tag, snapshot, rule }
}

/** Bind the declared rule before preparation and take two detached observations around the run. */
export function beginEffect(
  mission: Mission,
  finding: string,
  version: string,
  observer?: EffectObserver,
) {
  const rule = configuredRule(mission, finding)
  if (!rule) {
    check(observer === undefined, missing)
    return undefined
  }
  const operation = observer?.operation
  const salt = randomUUID()
  const encode = projection(salt)
  async function read(phase: 'before' | 'after') {
    try {
      return parseSnapshot(await observer?.observe({ phase, finding, version }))
    } catch {
      return undefined
    }
  }
  let before: EffectSnapshot | undefined
  return {
    binding: {
      effectRule: {
        digest: fingerprint(rule, finding),
        salt,
        operation: isIdentifier(operation) ? encode.tag(operation) : null,
      },
    },
    async capture() {
      before = await read('before')
      return before?.source === rule.source && isIdentifier(operation)
    },
    async finish(dir: string) {
      const after = await read('after')
      if (!before || !after || !isIdentifier(operation)) return { status: 'unknown' }
      const status = assessEffect(rule, operation, before, after)
      const file = join(dir, 'effect.json')
      save(file, { before: encode.snapshot(before), after: encode.snapshot(after) })
      return { status, hash: fileHash(file) }
    },
  }
}

interface EffectReceipt {
  attemptDir: string
  effectRule: unknown
  effect: unknown
}

/** Recompute the verdict from the sealed projection on every use of a correction. */
export function recheckEffect(mission: Mission, finding: string, record: EffectReceipt) {
  const rule = configuredRule(mission, finding)
  const { effectRule: binding, effect } = record
  if (!rule && binding === undefined && effect === undefined) return
  check(rule && isRecord(binding) && binding.digest === fingerprint(rule, finding), missing)
  check(isIdentifier(binding.salt) && isIdentifier(binding.operation), missing)
  check(
    isRecord(effect) && effect.status === 'supported' && typeof effect.hash === 'string',
    missing,
  )
  const data = readVerifiedJson(join(record.attemptDir, 'effect.json'), effect.hash, missing)
  const encoded = projection(binding.salt).rule(rule)
  check(
    isRecord(data) &&
      assessEffect(encoded, binding.operation, data.before, data.after) === 'supported',
    missing,
  )
}
