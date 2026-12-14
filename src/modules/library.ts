import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { redact } from '../context/safety.js'
import { checkOutput } from '../core/persistence/artifacts.js'
import { read, save } from '../core/persistence/json.js'
import { isRecord, requireThat as check } from '../core/shared/assertions.js'
import { digest } from '../core/shared/hash.js'
import type { RunContext } from '../core/types.js'
import { exportKnowledge } from './review.js'

interface RuleProvenance {
  finding: string
  reportHash: string
  reviewedAt: string
}

/** A current rule whose originating report and review can still be verified. */
export interface LibraryRule {
  id: string
  rule: string
  applies: string
  source: string
  version: string
  expires: string
}

function directory(ctx: RunContext) {
  const { project, version, blind } = ctx.mission
  check(!blind, 'Memória desativada em investigação cega')
  check(
    typeof project === 'string' && project.trim() && typeof version === 'string' && version.trim(),
    'Informe project e version',
  )
  check(process.env.QA_MEMORY_DIR, 'Configure QA_MEMORY_DIR para a biblioteca local')
  return join(resolve(process.env.QA_MEMORY_DIR), digest(project))
}
/** Store a rule whose source finding has a current confirmed review. */
export function remember(ctx: RunContext, input: unknown) {
  const dir = directory(ctx)
  const rule = exportKnowledge(ctx, input)
  check(rule.version === ctx.mission.version, 'Versão da regra não corresponde à missão')
  for (const item of [rule.rule, rule.source, rule.applies, rule.reviewer])
    check(
      item.length <= 1200 && redact(item) === item,
      'Revise tamanho e dados sensíveis antes de salvar',
    )
  const { finding, reportHash } = rule.provenance
  const id = digest(JSON.stringify([reportHash, finding, rule.rule]))
  checkOutput(dir, true)
  mkdirSync(dir, { recursive: true })
  save(join(dir, id + '.json'), { id, rule, origin: resolve(ctx.dir) })
  return { id, expires: rule.expires }
}

function readProvenance(value: unknown): RuleProvenance | undefined {
  if (!isRecord(value)) return undefined
  const { finding, reportHash, reviewedAt } = value
  if (
    typeof finding !== 'string' ||
    typeof reportHash !== 'string' ||
    typeof reviewedAt !== 'string'
  )
    return undefined
  return { finding, reportHash, reviewedAt }
}

function readStoredRule(file: string) {
  const stored = read(file)
  if (!isRecord(stored) || typeof stored.id !== 'string' || typeof stored.origin !== 'string')
    return undefined
  const { id, origin, rule } = stored
  if (!isRecord(rule)) return undefined
  const { rule: description, applies, source, version, expires } = rule
  if (
    typeof description !== 'string' ||
    typeof applies !== 'string' ||
    typeof source !== 'string' ||
    typeof version !== 'string' ||
    typeof expires !== 'string'
  )
    return undefined
  const provenance = readProvenance(rule.provenance)
  if (!provenance) return undefined
  return {
    origin,
    rule: { id, rule: description, applies, source, version, expires },
    provenance,
  }
}

function hasCurrentEvidence(origin: string, { finding, reportHash, reviewedAt }: RuleProvenance) {
  const decoded = read(join(origin, 'reviews.json'))
  if (!Array.isArray(decoded)) return false
  const reviews: readonly unknown[] = decoded
  const latest = reviews.findLast((record) => {
    check(record !== null, 'Revisão inválida')
    return isRecord(record) && record.finding === finding
  })
  return (
    isRecord(latest) &&
    latest.verdict === 'confirmed' &&
    latest.at === reviewedAt &&
    latest.reportHash === reportHash &&
    digest(readFileSync(join(origin, 'report.json'))) === reportHash
  )
}

function eligibleRule(file: string, version: string | undefined, query: string) {
  try {
    const stored = readStoredRule(file)
    if (!stored) return undefined
    const { rule, origin, provenance } = stored
    if (rule.version !== version || !(Date.parse(rule.expires) > Date.now())) return undefined
    if (!hasCurrentEvidence(origin, provenance)) return undefined
    if (![rule.rule, rule.applies].join(' ').toLowerCase().includes(query.toLowerCase()))
      return undefined
    return rule
  } catch {
    // Missing or revoked evidence is ineligible.
    return undefined
  }
}

/** Retrieve current rules backed by intact reviewed evidence. */
export function recall(ctx: RunContext, query = ''): LibraryRule[] {
  const dir = directory(ctx)
  const rules: LibraryRule[] = []
  if (!existsSync(dir)) return rules
  for (const file of readdirSync(dir).filter((f) => /^[a-f0-9]{64}\.json$/.test(f))) {
    const rule = eligibleRule(join(dir, file), ctx.mission.version, query)
    if (rule) rules.push(rule)
    if (rules.length >= 20) break
  }
  return rules
}
