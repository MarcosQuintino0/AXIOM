import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { isRecord, requireThat as check } from '../../src/core/shared/assertions.js'
import type { ArchitectureIssue } from '../architecture.js'
import { readBase } from './base.js'

export const policyPath = 'quality/architecture-policy.json'
const project = fileURLToPath(new URL('../../', import.meta.url))

export interface Rule {
  name: string
  allows: string[]
  reason: string
  decision: string
}

function validLayer(name: unknown): name is string {
  return typeof name === 'string' && /^[a-z][a-z0-9-]*$/.test(name)
}

function parseRule(value: unknown): Rule {
  check(isRecord(value), 'Expected a layer policy.')
  const { name, allows, reason, decision } = value
  check(validLayer(name), 'Invalid layer name.')
  check(
    Array.isArray(allows) && allows.every(validLayer) && new Set(allows).size === allows.length,
    'Invalid boundaries for ' + name,
  )
  check(typeof reason === 'string' && reason.trim().length > 0, 'Missing rationale for ' + name)
  check(
    typeof decision === 'string' &&
      /^docs\/(?:engenharia\/mapa-dependencias|arquitetura\/decisoes\/\d{4}-[a-z0-9-]+)\.md$/.test(
        decision,
      ),
    'Invalid decision path for ' + name,
  )
  return { name, allows, reason, decision }
}

/** Parse and cross-check all origins and destinations, including layers with no source yet. */
export function parsePolicy(text: string) {
  const raw: unknown = JSON.parse(text)
  check(Array.isArray(raw) && raw.length > 0, 'Expected architecture rules.')
  const layers = raw.map(parseRule)
  const names = new Set(layers.map((rule) => rule.name))
  check(names.size === layers.length, 'Duplicate architecture layer.')
  for (const rule of layers) {
    check(
      rule.allows.every((target) => names.has(target)),
      'Undeclared destination for ' + rule.name,
    )
  }
  return layers
}

/** Load the project's declared relationships, shared by the gate and the map. */
export function layerRules(root = project) {
  return parsePolicy(readFileSync(join(root, policyPath), 'utf8'))
}

function different(left: Rule, right: Rule) {
  return [...left.allows].sort().join() !== [...right.allows].sort().join()
}

function decisionLines(text: string | undefined, name: string) {
  const layer = new RegExp('(^|[^a-z0-9-])' + name + '([^a-z0-9-]|$)', 'i')
  return (text ?? '')
    .split(/\r?\n/)
    .filter((line) => layer.test(line))
    .map((line) => line.trim().replace(/\s+/g, ' '))
}

function boundaryEdit(before: Rule | undefined, after: Rule | undefined) {
  if (!before || !after) return true
  return different(before, after)
}

function missingDecision(name: string, document: string | undefined, previous: string | undefined) {
  const existing = new Set(decisionLines(previous, name))
  return !decisionLines(document, name).some((line) => !existing.has(line))
}

/** Require a decision document for each layer and a changed decision for boundary edits. */
export function reviewDecisions(
  rules: Rule[],
  current: ReadonlyMap<string, string>,
  base: ReadonlyMap<string, string> | null,
) {
  const prior = base?.get(policyPath)
  const previous = prior ? parsePolicy(prior) : []
  const issues: ArchitectureIssue[] = []
  const changes: string[] = []
  const names = [...new Set([...rules, ...previous].map((rule) => rule.name))]
  for (const name of names) {
    const before = previous.find((row) => row.name === name)
    const after = rules.find((row) => row.name === name)
    const path = after?.decision ?? before?.decision
    if (!path) continue
    const changed = base && boundaryEdit(before, after)
    if (changed) changes.push(name)
    if (missingDecision(name, current.get(path), changed ? base.get(path) : undefined)) {
      issues.push({
        code: 'decision',
        file: '../' + policyPath,
        line: 1,
        message: 'Document the decision for ' + name + ' in ' + path,
      })
    }
  }
  return { issues, changes }
}

/** Check decision evidence using read-only Git objects from the PR base when supplied. */
export function checkPolicy(root: string, revision: string | undefined, rules = layerRules(root)) {
  const base = readBase(root, revision, [
    policyPath,
    'docs/engenharia/mapa-dependencias.md',
    'docs/arquitetura/decisoes',
  ])
  const documents = new Map<string, string>()
  const old = base?.get(policyPath)
  for (const { decision } of [...rules, ...(old ? parsePolicy(old) : [])]) {
    const file = join(root, decision)
    if (!documents.has(decision) && existsSync(file))
      documents.set(decision, readFileSync(file, 'utf8'))
  }
  return reviewDecisions(rules, documents, base)
}
