import { isDeepStrictEqual } from 'node:util'

import type { CatalogRule, Expectation } from '../../rules/model.js'
import type { MaintenanceContext } from '../model.js'
import {
  mergeSeeds,
  operationsOfRule,
  ruleSeed,
  type Seed,
  type Signal,
  sorted,
  type Suite,
} from './suite.js'

type Current = MaintenanceContext['catalog']['rules'][number]

/** Expected values are compared in memory only and never leave this module. */
function expectations(expected: Expectation[] = []) {
  return new Map(expected.map(({ key, value }) => [key, value]))
}

function differences(before: CatalogRule, after: Current) {
  const linked = new Set(after.cases.map(({ id }) => id))
  const lost = sorted(before.cases.map(({ id }) => id).filter((id) => !linked.has(id)))
  const notes: string[] = []
  if (before.source.revision !== after.source.revision)
    notes.push(
      'A regra mudou da revisão ' + before.source.revision + ' para ' + after.source.revision,
    )
  if (before.description !== after.description) notes.push('A descrição da regra mudou')
  if (!isDeepStrictEqual(expectations(before.expected), expectations(after.expected)))
    notes.push('A expectativa estruturada da regra mudou')
  if (lost.length) notes.push('Casos deixaram de estar ligados à regra: ' + lost.join(', '))
  return { notes, lost }
}

interface RuleChange {
  code: string
  detail: string
  risk: 'high' | 'medium'
  seed: Seed
  doubts: string[]
}

function removed(suite: Suite, before: CatalogRule): RuleChange {
  const seed = ruleSeed(
    suite,
    before.code,
    before.cases.map(({ id }) => id),
  )
  const doubts = seed.requirements.length
    ? [
        'A regra ' +
          before.code +
          ' saiu do catálogo e ainda é citada por requisitos. Qual a substitui?',
      ]
    : []
  return { code: before.code, detail: 'A regra saiu do catálogo', risk: 'high', seed, doubts }
}

function compared(suite: Suite, before: CatalogRule | undefined, after: Current): RuleChange[] {
  const { code } = after
  if (!before)
    return [
      {
        code,
        detail: 'Regra nova no catálogo',
        risk: 'medium',
        seed: ruleSeed(suite, code),
        doubts: [],
      },
    ]
  const { notes, lost } = differences(before, after)
  const seed = ruleSeed(suite, code, lost)
  return notes.map((detail) => ({ code, detail, risk: 'medium', seed, doubts: [] }))
}

function ruleChanges(suite: Suite): RuleChange[] {
  const previous = suite.context.baseline?.rules
  if (!previous) return []
  const before = new Map(previous.map((rule) => [rule.code, rule]))
  const current = suite.context.catalog.rules
  const present = new Set(current.map(({ code }) => code))
  return [
    ...current.flatMap((rule) => compared(suite, before.get(rule.code), rule)),
    ...previous.filter((rule) => !present.has(rule.code)).map((rule) => removed(suite, rule)),
  ]
}

function signalsOf(suite: Suite, { code, detail, risk, seed, doubts }: RuleChange): Signal[] {
  const base = {
    origin: 'rule' as const,
    subject: code,
    detail: code + ': ' + detail,
    risk,
    doubts,
    questions: [],
    ...mergeSeeds([seed]),
  }
  const operations = operationsOfRule(suite, code)
  if (!operations.length) return [{ ...base, item: { id: 'rule:' + code, operation: null } }]
  return operations.map((id) => ({ ...base, item: { id: 'operation:' + id, operation: id } }))
}

/** Compare the baseline catalog with the current one, by rule code. */
export function ruleSignals(suite: Suite): Signal[] {
  return ruleChanges(suite).flatMap((change) => signalsOf(suite, change))
}
