import { readFileSync } from 'node:fs'
import { relative, resolve, sep } from 'node:path'

import { isRecord } from '../../src/contracts/record.js'

function table(value: unknown, label: string) {
  if (!isRecord(value)) throw new Error('Invalid coverage table: ' + label)
  return value
}

/** Resolve c8's absolute paths against the same checkout used to compute the diff. */
export function coverageIndex(root: string, input: string) {
  const parsed: unknown = JSON.parse(readFileSync(resolve(root, input), 'utf8'))
  const files = new Map<string, unknown>()
  for (const [name, data] of Object.entries(table(parsed, 'files'))) {
    const path = relative(root, resolve(root, name)).split(sep).join('/')
    if (files.has(path)) throw new Error('Duplicate coverage for ' + path)
    files.set(path, data)
  }
  return files
}

function checkedCount(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new Error('Invalid coverage counter')
  return value
}

function startLine(location: unknown) {
  const start = table(location, 'location').start
  const line = checkedCount(table(start, 'start').line)
  if (line === 0) throw new Error('Invalid coverage line')
  return line
}

function counters(data: Record<string, unknown>, name: string, key: string) {
  const map = table(data[name], name)
  const hits = table(data[key], key)
  if (Object.keys(map).length !== Object.keys(hits).length)
    throw new Error('Mismatched coverage counters: ' + key)
  return { map, hits }
}

function lineCounts(data: Record<string, unknown>, changed: number[]) {
  const { map, hits } = counters(data, 'statementMap', 's')
  const lines = new Map<number, number>()
  for (const [id, location] of Object.entries(map)) {
    const line = startLine(location)
    // Match Istanbul line semantics when several statements share a source line.
    lines.set(line, Math.max(lines.get(line) ?? 0, checkedCount(hits[id])))
  }
  const unmapped = changed.filter((line) => !lines.has(line))
  const missed = changed.filter((line) => lines.get(line) === 0)
  return {
    covered: changed.length - unmapped.length - missed.length,
    total: changed.length,
    missed,
    unmapped,
  }
}

function branchData(raw: unknown, hits: Record<string, unknown>, id: string) {
  const branch = table(raw, 'branch')
  const counts: unknown = hits[id]
  const locations = branch.locations
  if (
    !Array.isArray(counts) ||
    !Array.isArray(locations) ||
    counts.length !== locations.length ||
    !counts.length
  )
    throw new Error('Invalid branch arms: ' + id)
  const decision = branch.line === undefined ? startLine(branch.loc) : checkedCount(branch.line)
  if (!decision) throw new Error('Invalid branch line: ' + id)
  return { counts, locations, decision }
}

function branchCounts(data: Record<string, unknown>, changed: Set<number>) {
  const { map, hits } = counters(data, 'branchMap', 'b')
  let total = 0
  const missed: { line: number; id: string; arm: number }[] = []
  for (const [id, raw] of Object.entries(map)) {
    const { counts, locations, decision } = branchData(raw, hits, id)
    for (const [arm, location] of locations.entries()) {
      const line = startLine(location)
      const count = checkedCount(counts[arm])
      if (!changed.has(decision) && !changed.has(line)) continue
      total++
      if (!count) missed.push({ line, id, arm })
    }
  }
  return { covered: total - missed.length, total, missed }
}

/** A changed branch decision counts each arm once. A change inside an arm counts its own start. */
export function measureFile(raw: unknown, changed: number[]) {
  const data = table(raw, 'file')
  return { lines: lineCounts(data, changed), branches: branchCounts(data, new Set(changed)) }
}
