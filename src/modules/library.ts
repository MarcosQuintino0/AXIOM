import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

import {
  attestEvidence,
  type EvidenceClaim,
  type EvidenceStatus,
  verifyEvidence,
} from '../context/library-integrity.js'
import { redact } from '../context/safety.js'
import { checkOutput } from '../core/persistence/artifacts.js'
import { read, save } from '../core/persistence/json.js'
import { isRecord, requireThat as check } from '../core/shared/assertions.js'
import { digest } from '../core/shared/hash.js'
import type { RunContext } from '../core/types.js'
import { exportKnowledge } from './review.js'

/** A current rule whose originating report and review can still be verified. */
export interface LibraryRule {
  id: string
  rule: string
  applies: string
  source: string
  version: string
  expires: string
}

/** The reuse state of one stored rule for the mission's project and version. */
export interface LibraryAudit {
  id: string
  status: EvidenceStatus | 'expired' | 'other-version' | 'invalid'
}

const entryPattern = /^[a-f0-9]{64}\.json$/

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

function ruleId(reportHash: string, finding: string, rule: string) {
  return digest(JSON.stringify([reportHash, finding, rule]))
}

/** Store a rule whose source finding, run evidence and full latest review are proven current. */
export function remember(ctx: RunContext, input: unknown) {
  const dir = directory(ctx)
  const rule = exportKnowledge(ctx, input)
  check(rule.version === ctx.mission.version, 'Versão da regra não corresponde à missão')
  for (const item of [rule.rule, rule.source, rule.applies, rule.reviewer])
    check(
      item.length <= 1200 && redact(item) === item,
      'Revise tamanho e dados sensíveis antes de salvar',
    )
  const origin = resolve(ctx.dir)
  const { finding, reportHash, reviewedAt } = rule.provenance
  const proof = attestEvidence(origin, { finding, reportHash, reviewedAt }, ctx.reviewEvidence)
  check(proof.status !== 'altered', 'Evidência do achado alterada desde a revisão')
  check(proof.status === 'current', 'Exige revisão confirmada vigente com evidência íntegra')
  const id = ruleId(reportHash, finding, rule.rule)
  // The finding title is unchecked report content and no reader needs it: keep it in the origin.
  const provenance = { reportHash, finding, reviewedAt, reviewFingerprint: proof.fingerprint }
  check(
    !creditedDifferently(dir, origin, provenance),
    'Revisão alterada sem novo veredito; registre uma nova revisão antes de salvar',
  )
  checkOutput(dir, true)
  mkdirSync(dir, { recursive: true })
  save(join(dir, id + '.json'), { id, rule: { ...rule, provenance }, origin })
  return { id, expires: rule.expires }
}

function readProvenance(value: unknown): EvidenceClaim | undefined {
  if (!isRecord(value)) return undefined
  const { finding, reportHash, reviewedAt, reviewFingerprint } = value
  if (
    typeof finding !== 'string' ||
    typeof reportHash !== 'string' ||
    typeof reviewedAt !== 'string' ||
    (reviewFingerprint !== undefined && typeof reviewFingerprint !== 'string')
  )
    return undefined
  return {
    finding,
    reportHash,
    reviewedAt,
    ...(reviewFingerprint === undefined ? {} : { reviewFingerprint }),
  }
}

function readStoredRule(file: string, name: string) {
  const stored = read(file)
  if (!isRecord(stored) || typeof stored.id !== 'string' || typeof stored.origin !== 'string')
    return undefined
  const { id, origin, rule } = stored
  if (!isRecord(rule) || name !== id + '.json') return undefined
  return parseStoredRule(id, origin, rule)
}

function parseStoredRule(id: string, origin: string, rule: Record<string, unknown>) {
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
  if (!provenance || id !== ruleId(provenance.reportHash, provenance.finding, description))
    return undefined
  return {
    origin,
    rule: { id, rule: description, applies, source, version, expires },
    provenance,
  }
}

type StoredRule = NonNullable<ReturnType<typeof readStoredRule>>

function* storedRules(dir: string, limit: number) {
  if (!existsSync(dir)) return
  const names = readdirSync(dir)
    .filter((name) => entryPattern.test(name))
    .sort()
  for (const name of names.slice(0, limit)) {
    try {
      yield { name, stored: readStoredRule(join(dir, name), name) }
    } catch {
      yield { name, stored: undefined }
    }
  }
}

/** Detect a review edited in place: the same verdict instant was already credited with other content. */
function creditedDifferently(dir: string, origin: string, claim: Required<EvidenceClaim>) {
  for (const { stored } of storedRules(dir, Infinity)) {
    if (
      stored?.origin === origin &&
      stored.provenance.reportHash === claim.reportHash &&
      stored.provenance.finding === claim.finding &&
      stored.provenance.reviewedAt === claim.reviewedAt &&
      stored.provenance.reviewFingerprint !== undefined &&
      stored.provenance.reviewFingerprint !== claim.reviewFingerprint
    )
      return true
  }
  return false
}

function auditRule({ rule, origin, provenance }: StoredRule, ctx: RunContext) {
  if (rule.version !== ctx.mission.version) return 'other-version'
  if (!(Date.parse(rule.expires) > Date.now())) return 'expired'
  return verifyEvidence(origin, provenance, ctx.reviewEvidence)
}

function matches(rule: LibraryRule, query: string) {
  return [rule.rule, rule.applies].join(' ').toLowerCase().includes(query.toLowerCase())
}

/** Retrieve current rules backed by intact sealed evidence and an unchanged latest review. */
export function recall(ctx: RunContext, query = ''): LibraryRule[] {
  const rules: LibraryRule[] = []
  for (const { stored } of storedRules(directory(ctx), Infinity)) {
    if (!stored || !matches(stored.rule, query)) continue
    if (auditRule(stored, ctx) === 'current') rules.push(stored.rule)
    if (rules.length >= 20) break
  }
  return rules
}

/** Report why each stored rule is, or is not, reusable without crediting unproven evidence. */
export function auditLibrary(ctx: RunContext, limit = 200): LibraryAudit[] {
  return Array.from(storedRules(directory(ctx), limit)).map(({ name, stored }) => ({
    id: name.slice(0, -5),
    status: stored ? auditRule(stored, ctx) : 'invalid',
  }))
}
