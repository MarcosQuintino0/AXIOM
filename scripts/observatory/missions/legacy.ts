import { readFileSync } from 'node:fs'

import { digest } from './ledger.js'
import type {
  Criterion,
  CriterionStatus,
  Decision,
  LegacyIndicator,
  LegacySummary,
} from './types.js'
import { legacySchema } from './types.js'

/** Adoption thresholds published in EXP-0008. Only aggregate table values are evaluated. */
const adoptionRule = {
  minProven: 11,
  maxTokenGrowth: 0.1,
  minMedianDrop: 0.15,
} as const

const row = /^\|([^|]+)\|([^|]+)\|([^|]+)\|\s*$/

/** Read the indicator table of a published result. Header and separator rows are skipped. */
function parseIndicators(markdown: string): LegacyIndicator[] {
  const rows = markdown
    .split(/\r?\n/)
    .flatMap((line) => {
      const match = row.exec(line.trim())
      return match ? [match] : []
    })
    .map(([, label = '', reference = '', candidate = '']) => ({
      label: label.trim(),
      reference: reference.trim(),
      candidate: candidate.trim(),
    }))
  return rows.filter((item) => item.label !== 'Indicador' && !/^-+$/.test(item.label))
}

/** Parse "11/12" into its parts. Returns null for any other shape. */
export function fraction(text: string): { passed: number; total: number } | null {
  const match = /^([0-9]+)\/([0-9]+)$/.exec(text)
  if (!match) return null
  const passed = Number(match[1])
  const total = Number(match[2])
  return Number.isSafeInteger(total) && total > 0 && passed <= total ? { passed, total } : null
}

/** Parse Brazilian number formatting such as "194.322" or "34,0 s". */
export function amount(text: string): number | null {
  const match = /^([0-9.]+(?:,[0-9]+)?)(?:\s*s)?$/.exec(text)
  const digits = match?.[1]
  return digits ? Number(digits.replaceAll('.', '').replace(',', '.')) : null
}

function find(indicators: LegacyIndicator[], label: string) {
  return indicators.find((item) => item.label === label)
}

function fractionCriterion(
  name: string,
  item: LegacyIndicator | undefined,
  minimum?: number,
): Criterion {
  const value = item ? fraction(item.candidate) : null
  if (!value) return { name, status: 'not-measured', detail: 'missing' }
  const status: CriterionStatus = value.passed >= (minimum ?? value.total) ? 'pass' : 'fail'
  return { name, status, detail: value.passed + '/' + value.total }
}

function threshold(value: number | null, passes: (value: number) => boolean, name: string) {
  const status: CriterionStatus = value === null ? 'not-measured' : passes(value) ? 'pass' : 'fail'
  const criterion: Criterion = {
    name,
    status,
    detail: value === null ? 'missing' : value.toFixed(4),
  }
  return criterion
}

function growth(item: LegacyIndicator | undefined) {
  const before = item ? amount(item.reference) : null
  const after = item ? amount(item.candidate) : null
  return before && after !== null ? (after - before) / before : null
}

function efficiency(indicators: LegacyIndicator[]): Criterion[] {
  const tokens = growth(find(indicators, 'Tokens, incluindo cache'))
  const median = growth(find(indicators, 'Mediana por braço'))
  return [
    threshold(tokens, (value) => value <= adoptionRule.maxTokenGrowth, 'token-growth'),
    threshold(median, (value) => -value >= adoptionRule.minMedianDrop, 'median-drop'),
    // Net gains per pair are described in prose only, so the aggregate import cannot confirm them.
    { name: 'net-gains', status: 'not-measured', detail: 'pairs not published as data' },
  ]
}

/** Require readiness and either net gains or faster completion within the token limit. */
export function decide(criteria: Criterion[]): Decision {
  const status = new Map(criteria.map((item) => [item.name, item.status]))
  const required = ['proven', 'controls', 'gaps', 'routing', 'critical', 'scope', 'objectives']
  const speed = [status.get('median-drop'), status.get('token-growth')]
  const net = status.get('net-gains')
  if (required.some((name) => status.get(name) === 'fail')) return 'keep-reference'
  if (net === 'fail' && speed.includes('fail')) return 'keep-reference'
  if (
    required.every((name) => status.get(name) === 'pass') &&
    (net === 'pass' || speed.every((v) => v === 'pass'))
  )
    return 'adopt-candidate'
  return 'undetermined'
}

/** Aggregate tables alone cannot demonstrate scope, critical cases and objective-level compliance. */
export function importLegacy(source: string, path: string = source): LegacySummary {
  const text = readFileSync(path, 'utf8')
  const indicators = parseIndicators(text)
  if (!indicators.length) throw new Error('No indicator table in ' + source)
  const criteria: Criterion[] = [
    fractionCriterion('labels', find(indicators, 'Veredito compatível com a regra')),
    fractionCriterion(
      'proven',
      find(indicators, 'Veredito com prova aceita'),
      adoptionRule.minProven,
    ),
    fractionCriterion('controls', find(indicators, 'Controles saudáveis reconhecidos')),
    fractionCriterion('gaps', find(indicators, 'Lacunas com comprovação aceita')),
    fractionCriterion('routing', find(indicators, 'Objetivos exatos nos inéditos'), 23),
    ...efficiency(indicators),
  ]
  return {
    schema: legacySchema,
    source,
    digest: digest(text.replace(/\r\n/g, '\n')),
    indicators,
    criteria,
    decision: decide(criteria),
  }
}
