import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { isRecord, requireThat as check } from '../../src/core/shared/assertions.js'
import { layer } from '../architecture.js'
import { coverageIndex, measureFile } from '../coverage/measurement.js'
import type { SourceFacts } from './facts.js'
import type { FileSummary } from './map.js'

export interface Coverage {
  covered: number
  total: number
  percent: number
}

interface Review {
  importance: 'high' | 'medium' | 'low' | null
  effort: 'small' | 'medium' | 'large' | null
  confirmed: { id: string; source: string }[] | null
  reason: string
}

export interface Coupling {
  imports: number
  consumers: number
  added: string[]
  removed: string[]
}

export interface Advisory {
  file: string
  line: number
  code: 'cli-logic' | 'contract-location'
  message: string
}

export interface Priority {
  lines: number
  complexity: number
  coverage: Coverage | null
  review: Review | null
  delta: Coupling | null
  reasons: string[]
  missing: string[]
  points: number
  rank: number
}

function defects(root: string, value: unknown) {
  if (value === undefined) return null
  check(Array.isArray(value), 'Expected reviewed defects.')
  const entries = value.map((entry: unknown) => {
    check(isRecord(entry), 'Expected defect evidence.')
    const { id, source } = entry
    check(
      typeof id === 'string' &&
        id.trim() &&
        typeof source === 'string' &&
        /^tests\/[a-z0-9/-]+\.test\.ts$/.test(source) &&
        existsSync(join(root, source)),
      'Missing defect reference.',
    )
    return { id, source }
  })
  check(
    new Set(entries.map((entry) => entry.id)).size === entries.length,
    'Duplicate defect reference.',
  )
  return entries
}

function review(root: string, entry: Record<string, unknown>): Review {
  const { importance = null, effort = null, reason } = entry
  check(
    importance === null || importance === 'high' || importance === 'medium' || importance === 'low',
    'Invalid importance.',
  )
  check(
    effort === null || effort === 'small' || effort === 'medium' || effort === 'large',
    'Invalid effort.',
  )
  check(typeof reason === 'string' && reason.trim(), 'Missing review rationale.')
  return { importance, effort, reason, confirmed: defects(root, entry.confirmed) }
}

/** Load explicitly reviewed priorities and test references. Missing defect data stays unknown. */
export function readReviews(root: string) {
  const input: unknown = JSON.parse(
    readFileSync(join(root, 'quality/architecture-evidence.json'), 'utf8'),
  )
  check(Array.isArray(input), 'Expected evidence rows.')
  const records = new Map<string, Review>()
  for (const entry of input) {
    check(
      isRecord(entry) &&
        typeof entry.file === 'string' &&
        /^[a-z0-9/-]+\.(?:ts|mjs)$/.test(entry.file),
      'Invalid reviewed path.',
    )
    check(
      !records.has(entry.file) && existsSync(join(root, 'src', entry.file)),
      'Invalid or duplicate review: ' + entry.file,
    )
    records.set(entry.file, review(root, entry))
  }
  return records
}

/** Use all mapped lines in the file, independent of changed-line coverage. */
export function mappedCoverage(data: unknown): Coverage | null {
  check(isRecord(data) && isRecord(data.statementMap), 'Missing statement map.')
  const lines = new Set<number>()
  for (const entry of Object.values(data.statementMap)) {
    check(
      isRecord(entry) && isRecord(entry.start) && typeof entry.start.line === 'number',
      'Missing line.',
    )
    lines.add(entry.start.line)
  }
  if (!lines.size) return null
  const { covered, total } = measureFile(data, [...lines]).lines
  return { covered, total, percent: Math.floor((10000 * covered) / total) / 100 }
}

function coverageFor(data: unknown, path: string, warnings: string[]) {
  try {
    return mappedCoverage(data)
  } catch {
    warnings.push('Cobertura inválida em ' + path)
    return null
  }
}

/** Treat missing, outdated or malformed c8 data as unknown and report the reason. */
export function readCoverage(root: string, paths: Iterable<string>) {
  const file = 'coverage/coverage-final.json'
  const records = new Map<string, Coverage>()
  const warnings: string[] = []
  if (!existsSync(join(root, file)))
    return { records, warnings: ['Cobertura indisponível. Gere a cobertura antes do mapa.'] }
  try {
    const index = coverageIndex(root, file)
    const generated = statSync(join(root, file)).mtimeMs
    for (const path of paths) {
      const name = 'src/' + path
      if (!index.has(name)) continue
      if (statSync(join(root, name)).mtimeMs > generated) {
        warnings.push('Cobertura anterior à alteração de ' + name)
        continue
      }
      const coverage = coverageFor(index.get(name), name, warnings)
      if (coverage) records.set(path, coverage)
    }
  } catch {
    warnings.push('Não foi possível validar o relatório de cobertura.')
  }
  return { records, warnings }
}

interface Inputs {
  facts: SourceFacts
  commits: number
  review: Review | null
  coverage: Coverage | null
  delta: Coupling | null
}

function missingInputs(input: Inputs) {
  const missing: string[] = []
  if (!input.coverage) missing.push('cobertura')
  if (!input.review?.confirmed) missing.push('defeitos confirmados')
  if (!input.review?.importance) missing.push('importância')
  if (!input.review?.effort) missing.push('esforço')
  if (!input.commits) missing.push('histórico Git')
  if (!input.delta) missing.push('comparação de acoplamento')
  return missing
}

function structuralSignals(node: FileSummary, { facts, commits, coverage, delta }: Inputs) {
  const reasons: string[] = []
  if (facts.lines >= 350) reasons.push('Pelo menos 350 linhas')
  if (facts.complexity >= 10) reasons.push('Complexidade estimada a partir de 10')
  if (commits >= 5 && node.changes >= 3 && node.changes * 10 >= commits)
    reasons.push('Alterações frequentes')
  if (node.runtime + node.consumers.length >= 8) reasons.push('Oito ou mais relações de execução')
  if (delta && (delta.imports > 0 || delta.consumers > 0)) reasons.push('Acoplamento crescente')
  if (coverage && coverage.percent < 90) reasons.push('Cobertura de linhas abaixo de 90%')
  return reasons
}

/** Rank observed risk first, using effort only to break ties. Unknown evidence never earns credit. */
export function priorityFor(node: FileSummary, input: Inputs): Priority {
  const { facts, review, coverage, delta } = input
  const reasons = structuralSignals(node, input)
  let points = reasons.length
  if (review?.confirmed?.length) {
    points += 2
    reasons.push('Defeito confirmado (+2)')
  }
  if (review?.importance === 'high') {
    points += 2
    reasons.push('Importância alta (+2)')
  } else if (review?.importance === 'medium') {
    points++
    reasons.push('Importância média')
  }
  const effort = review?.effort
  const tie = effort === 'small' ? 2 : effort === 'medium' ? 1 : 0
  return {
    lines: facts.lines,
    complexity: facts.complexity,
    review,
    coverage,
    delta,
    points,
    rank: points * 3 + tie,
    missing: missingInputs(input),
    reasons,
  }
}

/** Flag narrow, reviewable syntax patterns without blocking valid adapters. */
export function advisories(nodes: FileSummary[], facts: ReadonlyMap<string, SourceFacts>) {
  const warnings: Advisory[] = []
  const shared = new Set<string>()
  for (const node of nodes) {
    for (const edge of node.imports) {
      if (edge.kind === 'type' && layer(node.path) !== layer(edge.target)) shared.add(edge.target)
    }
  }
  for (const [file, observation] of facts) {
    for (const line of observation.cliLogic)
      warnings.push({
        file,
        line,
        code: 'cli-logic',
        message: 'A CLI ordena ou agrega valores. Verifique se a regra pertence ao módulo.',
      })
    if (
      !observation.declaredTypes ||
      !shared.has(file) ||
      ['contracts', 'core'].includes(layer(file))
    )
      continue
    warnings.push({
      file,
      line: observation.declaredTypes,
      code: 'contract-location',
      message:
        'Tipos públicos em arquivo dedicado são usados por outra camada. Avalie src/contracts.',
    })
  }
  return warnings
}
