import { isDeepStrictEqual as equal } from 'node:util'

import type { PropertyPath } from '../../contracts/planning.js'
import { isObjectLike } from '../../tools/browser-values.js'
import type { ComparisonExecution, ExecutionGroups } from '../compare-records.js'
import type { ComparisonStep } from '../compare-scope.js'
import { type ComparisonCheck, type ComparisonRule, verdict } from './assessment.js'
import { missing, observed, project, unordered } from './observed.js'

function example(value: unknown) {
  const result = JSON.stringify(value)
  return result === undefined || result.length <= 240
    ? value
    : { preview: result.slice(0, 240), truncated: true }
}

function ownValue(record: Record<string, unknown>, key: string) {
  return Object.hasOwn(record, key) ? record[key] : missing
}

function changedPaths(base: unknown, candidate: unknown) {
  const changes: PropertyPath[] = []
  function visit(previous: unknown, current: unknown, path: PropertyPath) {
    if (changes.length === 12 || equal(previous, current)) return
    if (
      isObjectLike(previous) &&
      isObjectLike(current) &&
      Array.isArray(previous) === Array.isArray(current) &&
      path.length < 12
    ) {
      for (const key of new Set([...Object.keys(previous), ...Object.keys(current)])) {
        visit(ownValue(previous, key), ownValue(current, key), [...path, key])
        if (changes.length === 12) break
      }
    } else changes.push(path)
  }
  visit(base, candidate, [])
  return changes
}

function ariaDelta(base: unknown, candidate: unknown) {
  if (
    !isObjectLike(base) ||
    !isObjectLike(candidate) ||
    typeof base.aria !== 'string' ||
    typeof candidate.aria !== 'string'
  )
    return undefined
  const left = base.aria
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const right = candidate.aria
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  function removed(originalLines: string[], remainingLines: string[]) {
    const counts = new Map<string, number>()
    for (const line of remainingLines) counts.set(line, (counts.get(line) ?? 0) + 1)
    return originalLines
      .filter((line: string) => {
        const count = counts.get(line) ?? 0
        if (count) counts.set(line, count - 1)
        return count === 0
      })
      .slice(0, 12)
  }
  return { removed: removed(left, right), added: removed(right, left) }
}

const stable = (samples: unknown[]) => samples.every((row: unknown) => equal(row, samples[0]))

function ruleVerdict(base: unknown, candidate: unknown, rule: ComparisonRule) {
  if (Object.hasOwn(rule, 'baseline') && !equal(base, rule.baseline))
    return verdict('inconclusive', 'A referência não corresponde ao oráculo')
  if (rule.expectation === 'change')
    return equal(candidate, rule.candidate)
      ? verdict('expected-change', 'As duas versões correspondem aos valores previstos')
      : verdict('inconclusive', 'A candidata não corresponde à mudança prevista')
  return equal(base, candidate)
    ? verdict('unchanged', 'A observação preservou o valor de referência')
    : verdict('regression', 'A candidata violou a regra de preservação registrada')
}

function sameAssertionFailed(base: unknown, candidate: unknown) {
  return (
    isObjectLike(base) &&
    isObjectLike(candidate) &&
    base.passed === true &&
    candidate.passed === false &&
    base.operator === candidate.operator &&
    equal(base.expected, candidate.expected)
  )
}

function valueVerdict(
  base: unknown,
  candidate: unknown,
  rule: ComparisonRule | undefined,
  {
    step,
    assertionSource,
  }: { step: ComparisonStep | undefined; assertionSource: string | undefined },
) {
  if (rule) return ruleVerdict(base, candidate, rule)
  if (assertionSource && step?.action === 'assert' && sameAssertionFailed(base, candidate)) {
    return verdict('regression', 'A mesma asserção passou na referência e falhou na candidata')
  }
  if (step?.action === 'assert' && isObjectLike(base) && base.passed === false)
    return verdict('inconclusive', 'A asserção já falhava na referência')
  return equal(base, candidate)
    ? verdict('unchanged', 'A observação se repetiu nas duas versões')
    : verdict('inconclusive', 'Diferença reproduzida sem oráculo para classificá-la')
}

/** Classify repeatable values only after checking presence and stability on both sides. */
export function valueReport(
  groups: ExecutionGroups,
  item: ComparisonCheck,
  step: ComparisonStep | undefined,
  assertionSource: string | undefined,
) {
  const sample = (execution: ComparisonExecution) => {
    const value = project(observed(execution, item.at), item.path)
    return value !== missing && item.mode === 'unordered' ? unordered(value) : value
  }
  const [baseline, candidate] = [groups[0].map(sample), groups[1].map(sample)]
  if (
    !baseline.length ||
    !candidate.length ||
    [...baseline, ...candidate].some((value) => value === missing || value === undefined)
  )
    return verdict('inconclusive', 'Observação ausente, incompleta ou truncada')
  if (!stable(baseline) || !stable(candidate))
    return verdict('inconclusive', 'A observação variou entre repetições da mesma versão')
  const [base, next] = [baseline[0], candidate[0]]
  const source = item.rule?.source ?? assertionSource
  return {
    ...valueVerdict(base, next, item.rule, { step, assertionSource }),
    source,
    baseline: example(base),
    candidate: example(next),
    changedPaths: changedPaths(base, next),
    aria: item.layer === 'accessibility' ? ariaDelta(base, next) : undefined,
  }
}
