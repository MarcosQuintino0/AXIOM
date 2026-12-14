import type { EvidenceGap, MissionSources } from '../evidence-types.js'
import type { IndexedFile } from '../intelligence-evidence.js'
import { contentId } from '../intelligence-store.js'
import { projectPath, text } from './terms.js'

interface RuleInput {
  subject?: unknown
  statement?: unknown
  value?: unknown
  scope?: unknown
  source?: unknown
  line?: unknown
  expires?: unknown
  version?: unknown
}

interface MissionRules extends Pick<MissionSources, 'mode' | 'ticket'> {
  rules?: readonly RuleInput[]
}

export interface RuleEvidence {
  subject: string
  statement: string
  value: string
  scope: string
  source: string
  line?: number | undefined
  field?: string
  revision: string
  sourceHash?: string | undefined
  expires?: string | undefined
  origin: 'mission-rule' | 'ticket-criterion' | 'confirmed-rule'
  reportHash?: string
  reviewedAt?: string
  finding?: string
}

function validLine(line: unknown, anchor: IndexedFile | undefined): line is number | undefined {
  return (
    line === undefined ||
    (typeof line === 'number' &&
      Number.isSafeInteger(line) &&
      line >= 1 &&
      (!anchor || line <= anchor.lines))
  )
}

function validExpiry(expires: unknown): expires is string | undefined {
  return (
    expires === undefined || (typeof expires === 'string' && Number.isFinite(Date.parse(expires)))
  )
}

function isCurrent(item: RuleInput, version: string | null, source: string, gaps: EvidenceGap[]) {
  if (item.version !== undefined && item.version !== version) {
    gaps.push({ code: 'rule-version-mismatch', source })
    return false
  }
  if (typeof item.expires === 'string' && item.expires && Date.parse(item.expires) <= Date.now()) {
    gaps.push({ code: 'rule-expired', source })
    return false
  }
  return true
}

function ruleFields(item: RuleInput, files: ReadonlyMap<string, IndexedFile>) {
  const subject = text(item?.subject, 160)
  const statement = text(item?.statement, 450)
  const value = text(item?.value, 180)
  const scope = text(item?.scope, 100)
  const source = item?.source === undefined ? 'mission.json' : projectPath(item.source)
  const anchor = source ? files.get(source) : undefined
  return { subject, statement, value, scope, source, anchor }
}

function explicitRule(
  item: RuleInput,
  files: ReadonlyMap<string, IndexedFile>,
  version: string | null,
  gaps: EvidenceGap[],
): RuleEvidence | undefined {
  const { subject, statement, value, scope, source, anchor } = ruleFields(item, files)
  if (
    !subject ||
    !statement ||
    !source ||
    (source !== 'mission.json' && !anchor) ||
    !validLine(item.line, anchor) ||
    !validExpiry(item.expires)
  ) {
    gaps.push({ code: 'rule-invalid' })
    return undefined
  }
  if (!isCurrent(item, version, source, gaps)) return undefined
  return {
    subject,
    statement,
    value,
    scope,
    source,
    line: item.line,
    revision: contentId([subject, scope, statement, value, source, item.line, item.expires]),
    sourceHash: anchor?.hash,
    expires: item.expires,
    origin: 'mission-rule',
  }
}

function ticketCriteria(mission: MissionRules): unknown[] {
  return Array.isArray(mission.ticket?.acceptanceCriteria) && mission.mode === 'ticket'
    ? mission.ticket.acceptanceCriteria
    : []
}

/** Collect explicit mission rules and ticket acceptance criteria. */
export function declaredRules(
  mission: MissionRules,
  files: ReadonlyMap<string, IndexedFile>,
  version: string | null,
  gaps: EvidenceGap[],
) {
  const items: readonly RuleInput[] = Array.isArray(mission.rules) ? mission.rules : []
  const criteria = ticketCriteria(mission)
  if (items.length > 60 || criteria.length > 20) gaps.push({ code: 'rule-limit' })
  const rules: RuleEvidence[] = []
  for (const item of items.slice(0, 60)) {
    const rule = explicitRule(item, files, version, gaps)
    if (rule) rules.push(rule)
  }
  for (const [index, item] of criteria.slice(0, 20).entries()) {
    const statement = text(item, 450)
    if (statement)
      rules.push({
        subject: 'Critério ' + (index + 1),
        statement,
        value: '',
        scope: text(mission.ticket?.id, 100),
        source: 'mission.json',
        field: 'ticket.acceptanceCriteria.' + index,
        origin: 'ticket-criterion',
        revision: contentId([mission.ticket?.id, index, statement]),
      })
  }
  return rules
}
