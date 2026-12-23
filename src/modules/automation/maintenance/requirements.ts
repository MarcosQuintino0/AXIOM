import { requireThat as check } from '../../../core/shared/assertions.js'
import { scalar } from '../api/capture/runner/api-capture-model.js'
import { CASE_ID } from '../case-id.js'
import type { Scalar, Subject } from '../diagnostics/types.js'
import { fields, list, oneOf, relativePath, text } from '../input-fields.js'
import { FAMILY_IDS } from '../risk/families.js'
import { refuseAmbiguousReadings } from './ambiguity.js'
import {
  APPROVED_CHANGES,
  type OperationLink,
  type ProofApproval,
  type Requirement,
  type RequirementSet,
  STEPS,
  type TransitionRequirement,
} from './model.js'

const MAX_ITEMS = 5000
const STAGES = ['request', 'api', 'persistence'] as const
const ENDPOINT = /^(?:GET|PUT|POST|DELETE|OPTIONS|HEAD|PATCH|TRACE) \/\S*$/u

function parseAll<T>(value: unknown, where: string, parse: (item: unknown, at: string) => T) {
  return list(value ?? [], where, MAX_ITEMS).map((item, index) =>
    parse(item, where + '[' + index + ']'),
  )
}

function unique<T extends { id: string }>(items: T[], where: string) {
  const seen = new Set<string>()
  for (const { id } of items) {
    check(!seen.has(id), where + ' repeats the ID ' + id)
    seen.add(id)
  }
  return items
}

function expectedValue(value: unknown, where: string): Scalar {
  check(scalar(value), where + ' must be text, a finite number, a boolean or null')
  return value
}

function caseId(value: unknown, where: string) {
  const id = text(value, where, 240)
  check(CASE_ID.test(id), where + ' is not a valid case ID')
  return id
}

function link(value: unknown, where: string): OperationLink {
  const data = fields(value, where, ['id', 'endpoint'], ['clients'])
  const endpoint = text(data.endpoint, where + '.endpoint', 520)
  check(ENDPOINT.test(endpoint), where + '.endpoint must look like GET /path')
  return {
    id: text(data.id, where + '.id', 300),
    endpoint,
    clients: parseAll(data.clients, where + '.clients', relativePath),
  }
}

function subject(data: Record<string, unknown>, where: string): Subject {
  return {
    stage: oneOf(data.stage, where + '.stage', STAGES),
    target: text(data.target, where + '.target', 500),
    field: text(data.field, where + '.field', 500),
  }
}

function count(value: unknown, where: string) {
  const times = value ?? 1
  check(
    typeof times === 'number' && Number.isInteger(times) && times >= 1 && times <= 200,
    where + ' must be an integer from 1 to 200',
  )
  return times
}

function flag(value: unknown, where: string) {
  const mandatory = value ?? true
  check(typeof mandatory === 'boolean', where + ' must be a boolean')
  return mandatory
}

const REQUIRED =
  'id rule revision operation family kind condition step stage target field expected case'.split(
    ' ',
  )

function requirement(value: unknown, where: string): Requirement {
  const optional = ['entity', 'times', 'mandatory', 'criterion', 'protects']
  const data = fields(value, where, REQUIRED, optional)
  const line = (name: string, max: number) => text(data[name], where + '.' + name, max)
  const rule = line('rule', 80)
  return {
    id: line('id', 120),
    rule,
    revision: line('revision', 80),
    operation: line('operation', 300),
    family: oneOf(data.family, where + '.family', FAMILY_IDS),
    kind: oneOf(data.kind, where + '.kind', ['field', 'effect']),
    condition: line('condition', 300),
    step: oneOf(data.step, where + '.step', STEPS),
    subject: subject(data, where),
    ...(data.entity !== undefined && { entity: line('entity', 500) }),
    expected: expectedValue(data.expected, where + '.expected'),
    times: count(data.times, where + '.times'),
    mandatory: flag(data.mandatory, where + '.mandatory'),
    case: caseId(data.case, where + '.case'),
    criterion: data.criterion === undefined ? rule : line('criterion', 500),
    ...(data.protects !== undefined && { protects: line('protects', 120) }),
  }
}

function stepTargets(value: unknown, where: string, target: string, steps: number) {
  const targets = list(value, where, MAX_ITEMS).map((item, index) =>
    text(item, where + '[' + index + ']', 500),
  )
  check(targets.length === steps, where + ' must list one target for each state in sequence')
  check(new Set(targets).size === targets.length, where + ' must not repeat a target')
  check(targets[0] === target, where + ' must start with the declared target')
  return targets
}

function transition(value: unknown, where: string): TransitionRequirement {
  const names = ['id', 'rule', 'revision', 'case', 'target', 'field', 'entity', 'sequence']
  const data = fields(value, where, names, ['targets'])
  const line = (name: string, max: number) => text(data[name], where + '.' + name, max)
  const sequence = parseAll(data.sequence, where + '.sequence', expectedValue)
  check(sequence.length >= 2, where + '.sequence must list at least two states')
  // Distinct targets tell equal neighbor states apart. Without them they would be one state.
  check(
    data.targets !== undefined ||
      sequence.every((state, index) => index === 0 || state !== sequence[index - 1]),
    where + '.sequence must not repeat the same state in a row',
  )
  const target = line('target', 500)
  return {
    id: line('id', 120),
    rule: line('rule', 80),
    revision: line('revision', 80),
    case: caseId(data.case, where + '.case'),
    target,
    field: line('field', 500),
    entity: line('entity', 500),
    sequence,
    ...(data.targets !== undefined && {
      targets: stepTargets(data.targets, where + '.targets', target, sequence.length),
    }),
  }
}

/** Validate the proof requirements that the suite author keeps next to the rule catalog. */
export function parseRequirements(value: unknown): RequirementSet {
  const where = 'requirements file'
  const data = fields(
    value,
    where,
    ['schema', 'author', 'requirements'],
    ['operations', 'transitions'],
  )
  check(data.schema === 1, where + ' schema must be 1')
  const set = {
    author: text(data.author, where + '.author', 120),
    operations: unique(parseAll(data.operations, 'operations', link), 'operations'),
    requirements: unique(parseAll(data.requirements, 'requirements', requirement), 'requirements'),
    transitions: unique(parseAll(data.transitions, 'transitions', transition), 'transitions'),
  }
  refuseAmbiguousReadings(set.requirements)
  return set
}

function approval(value: unknown, where: string): ProofApproval {
  const data = fields(value, where, ['requirement', 'kind', 'reviewer', 'reason', 'revision'])
  return {
    requirement: text(data.requirement, where + '.requirement', 120),
    kind: oneOf(data.kind, where + '.kind', APPROVED_CHANGES),
    reviewer: text(data.reviewer, where + '.reviewer', 120),
    reason: text(data.reason, where + '.reason', 500),
    revision: text(data.revision, where + '.revision', 80),
  }
}

/** Validate the reviewer's decisions about removed, weakened or changed proofs. */
export function parseApprovals(value: unknown): ProofApproval[] {
  const data = fields(value, 'approvals file', ['schema', 'approvals'])
  check(data.schema === 1, 'approvals file schema must be 1')
  const approvals = parseAll(data.approvals, 'approvals', approval)
  const keys = approvals.map((item) => JSON.stringify([item.requirement, item.kind]))
  check(new Set(keys).size === keys.length, 'approvals repeat a decision')
  return approvals
}
