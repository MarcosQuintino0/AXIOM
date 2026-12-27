import { isRecord } from '../../../contracts/record.js'
import { readProgram } from './agent-program.js'
import type { CaseSpec, Evidence, Impact, LabReceipt, Plan, Team } from './model.js'

type Fields = Record<string, unknown>

const invalid = () => new Error('Invalid stored record')

/** Require a stored object. */
export function record(value: unknown): Fields {
  if (!isRecord(value)) throw invalid()
  return value
}
/** Require a stored string. */
export function text(value: unknown): string {
  if (typeof value !== 'string') throw invalid()
  return value
}
/** Require a stored number. */
export function amount(value: unknown): number {
  if (typeof value !== 'number') throw invalid()
  return value
}
/** Require a stored boolean. */
export function flag(value: unknown): boolean {
  if (typeof value !== 'boolean') throw invalid()
  return value
}
/** Require a stored list and read every entry. */
export function list<T>(value: unknown, read: (entry: unknown) => T): T[] {
  if (!Array.isArray(value)) throw invalid()
  return value.map((entry: unknown) => read(entry))
}

/** Narrow a stored value to one of the words of a closed union. */
export function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T {
  const found = allowed.find((entry) => entry === value)
  if (found === undefined) throw invalid()
  return found
}

/** Read a stored list of strings. */
export const readStrings = (body: string): string[] => list(JSON.parse(body), text)

/** Read the team pinned by an attempt. The time limit of an older record is ignored. */
export function readTeam(body: string): Team {
  const team = record(JSON.parse(body))
  return {
    effort: oneOf(team.effort, ['light', 'moderate', 'high', 'maximum']),
    roles: list(team.roles, (entry) => {
      const role = record(entry)
      return {
        kind: oneOf(role.kind, ['coordinator', 'executor', 'reviewer']),
        number: amount(role.number),
        client: oneOf(role.client, ['simulated', 'claude', 'codex']),
      }
    }),
    ...(team.mode === undefined ? {} : { mode: oneOf(team.mode, ['agents']) }),
  }
}

function readCase(value: unknown): CaseSpec {
  const spec = record(value)
  return {
    id: text(spec.id),
    title: text(spec.title),
    origin: text(spec.origin),
    priority: oneOf(spec.priority, ['critical', 'high', 'normal']),
    rule: text(spec.rule),
    ...(spec.question === undefined ? {} : { question: text(spec.question) }),
    ...(spec.author === undefined ? {} : { author: text(spec.author) }),
    ...(spec.reason === undefined ? {} : { reason: text(spec.reason) }),
    ...(spec.program === undefined ? {} : { program: readProgram(spec.program, 'program') }),
  }
}

/** Read one stored version of a plan. */
export function readPlan(body: string): Plan {
  const plan = record(JSON.parse(body))
  return {
    version: amount(plan.version),
    reason: text(plan.reason),
    cases: list(plan.cases, readCase),
  }
}

/** Read the stored impact analysis. */
export function readImpact(body: string): Impact {
  const impact = record(JSON.parse(body))
  return {
    score: amount(impact.score),
    priority: oneOf(impact.priority, ['high', 'normal']),
    factors: list(impact.factors, (entry) => {
      const factor = record(entry)
      return { label: text(factor.label), points: amount(factor.points) }
    }),
    items: list(impact.items, (entry) => {
      const item = record(entry)
      return {
        from: text(item.from),
        to: text(item.to),
        reason: text(item.reason),
        reach: oneOf(item.reach, ['direct', 'indirect', 'outside']),
      }
    }),
  }
}

/** Read stored evidence. */
export function readEvidence(body: string): Evidence {
  const evidence = record(JSON.parse(body))
  const { caution, inconclusive, unsupported } = evidence
  return {
    subject: text(evidence.subject),
    expected: text(evidence.expected),
    observed: text(evidence.observed),
    matches: flag(evidence.matches),
    timeline: list(evidence.timeline, (entry) => {
      const line = record(entry)
      return { time: text(line.time), source: text(line.source), text: text(line.text) }
    }),
    ...(caution === undefined ? {} : { caution: text(caution) }),
    ...(unsupported === true && { unsupported }),
    ...(inconclusive === undefined ? {} : { inconclusive: text(inconclusive) }),
  }
}

/** Read the receipt of an applied operation. */
export function readReceipt(body: string): LabReceipt {
  const receipt = record(JSON.parse(body))
  return {
    key: text(receipt.key),
    sale: text(receipt.sale),
    time: text(receipt.time),
    text: text(receipt.text),
  }
}
