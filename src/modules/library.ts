import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { checkOutput, digest, read, requireThat as check, save } from '../core/store.js'
import { exportKnowledge } from './review.js'
import { redact } from '../context/safety.js'

import type { JsonObject, RunContext } from '../core/types.js'

interface StoredRule {
  id: string
  origin: string
  rule: {
    rule: string
    applies: string
    source: string
    version: string
    expires: string
    provenance: { finding: string; reportHash: string; reviewedAt: string }
  }
}

interface ReviewEvidence {
  finding: string
  verdict: string
  at: string
  reportHash: string
}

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
export function remember(ctx: RunContext, input: JsonObject) {
  const dir = directory(ctx)
  const rule = exportKnowledge(ctx, input)
  check(rule.version === ctx.mission.version, 'Versão da regra não corresponde à missão')
  for (const item of [rule.rule, rule.source, rule.applies, rule.reviewer])
    check(
      item.length <= 1200 && redact(item) === item,
      'Revise tamanho e dados sensíveis antes de salvar',
    )
  const id = digest(JSON.stringify([rule.provenance.reportHash, input.finding, rule.rule]))
  checkOutput(dir, true)
  mkdirSync(dir, { recursive: true })
  save(join(dir, id + '.json'), { id, rule, origin: resolve(ctx.dir) })
  return { id, expires: rule.expires }
}
/** Retrieve current rules backed by intact reviewed evidence. */
export function recall(ctx: RunContext, query = ''): LibraryRule[] {
  const dir = directory(ctx)
  const rules: LibraryRule[] = []
  if (!existsSync(dir)) return rules
  for (const file of readdirSync(dir).filter((f) => /^[a-f0-9]{64}\.json$/.test(f))) {
    try {
      const { rule, origin, id } = read<StoredRule>(join(dir, file))
      if (rule.version !== ctx.mission.version || !(Date.parse(rule.expires) > Date.now())) continue
      const { finding, reportHash, reviewedAt } = rule.provenance
      const latest = read<ReviewEvidence[]>(join(origin, 'reviews.json')).findLast(
        (r) => r.finding === finding,
      )
      if (
        latest?.verdict !== 'confirmed' ||
        latest.at !== reviewedAt ||
        latest.reportHash !== reportHash
      )
        continue
      if (digest(readFileSync(join(origin, 'report.json'))) !== reportHash) continue
      if (![rule.rule, rule.applies].join(' ').toLowerCase().includes(query.toLowerCase())) continue
      rules.push({
        id,
        rule: rule.rule,
        applies: rule.applies,
        source: rule.source,
        version: rule.version,
        expires: rule.expires,
      })
    } catch {
      /* Missing or revoked evidence is ineligible. */
    }
    if (rules.length >= 20) break
  }
  return rules
}
