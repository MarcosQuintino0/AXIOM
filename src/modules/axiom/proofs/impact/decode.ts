/* Reading of a stored dossier. The vault checked the digest, and the shape is checked here. */
import { amount, list, oneOf, record, text } from '../../missions/store-decode.js'
import type {
  Excerpt,
  ImpactDossier,
  RuleMention,
  SourceChange,
  SourceGap,
  SourceReach,
  SourceRisk,
} from './model.js'

const kinds = ['file', 'document', 'test'] as const

function excerpt(value: unknown): Excerpt {
  const entry = record(value)
  return {
    source: text(entry.source),
    line: amount(entry.line),
    version: oneOf(entry.version, ['base', 'head', 'workspace']),
    text: text(entry.text),
  }
}

function change(value: unknown): SourceChange {
  const entry = record(value)
  return {
    source: text(entry.source),
    repository: text(entry.repository),
    layer: oneOf(entry.layer, ['frontend', 'backend', 'unknown']),
    status: oneOf(entry.status, ['added', 'changed', 'removed']),
    added: amount(entry.added),
    removed: amount(entry.removed),
    symbols: list(entry.symbols, text),
    evidence: list(entry.evidence, excerpt),
  }
}

function reach(value: unknown): SourceReach {
  const entry = record(value)
  return {
    change: text(entry.change),
    target: text(entry.target),
    kind: oneOf(entry.kind, kinds),
    reach: oneOf(entry.reach, ['direct', 'indirect']),
    via: list(entry.via, (item) => {
      const step = record(item)
      return { from: text(step.from), link: text(step.link), to: text(step.to) }
    }),
    evidence: list(entry.evidence, excerpt),
  }
}

function risk(value: unknown): SourceRisk {
  const entry = record(value)
  return {
    title: text(entry.title),
    priority: oneOf(entry.priority, ['high', 'medium', 'low']),
    change: text(entry.change),
    affected: list(entry.affected, text),
    evidence: list(entry.evidence, excerpt),
  }
}

function rule(value: unknown): RuleMention {
  const entry = record(value)
  return {
    id: text(entry.id),
    title: text(entry.title),
    state: oneOf(entry.state, ['approved', 'divergent']),
    mentions: list(entry.mentions, excerpt),
  }
}

function gap(value: unknown): SourceGap {
  const { code, text: reason, source } = record(value)
  return {
    code: text(code),
    text: text(reason),
    ...(source === undefined ? {} : { source: text(source) }),
  }
}

function originOf(value: unknown): ImpactDossier['origin'] {
  const entry = record(value)
  return {
    title: text(entry.title),
    authorization: text(entry.authorization),
    notice: text(entry.notice),
    profile: text(entry.profile),
  }
}

/** Read a stored dossier. Throws when the shape is not the expected one. */
export function decodeDossier(body: string): ImpactDossier {
  const dossier = record(JSON.parse(body))
  return {
    attempt: text(dossier.attempt),
    ticketNumber: text(dossier.ticketNumber),
    version: text(dossier.version),
    captured: text(dossier.captured),
    state: oneOf(dossier.state, ['ready', 'no-version', 'unavailable']),
    origin: originOf(dossier.origin),
    repositories: list(dossier.repositories, (value) => {
      const { name, path, base, head } = record(value)
      return { name: text(name), path: text(path), base: text(base), head: text(head) }
    }),
    files: list(dossier.files, (value) => {
      const { source, kind, sha256 } = record(value)
      return { source: text(source), kind: oneOf(kind, kinds), sha256: text(sha256) }
    }),
    changes: list(dossier.changes, change),
    reaches: list(dossier.reaches, reach),
    risks: list(dossier.risks, risk),
    rules: list(dossier.rules, rule),
    gaps: list(dossier.gaps, gap),
    limits: list(dossier.limits, text),
  }
}
