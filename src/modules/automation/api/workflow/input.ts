import { requireThat as check } from '../../../../core/shared/assertions.js'
import { choice, entries, fields, label, unique } from '../../../product-map/validation.js'
import { parseEvent } from './input-events.js'
import { boundedInteger, instant, labels } from './input-fields.js'
import type { Actors, Budget, Mission, Source, WorkflowInput } from './model.js'

function budget(value: unknown): Budget {
  const raw = fields(value, 'maxEvents maxWorkUnits maxElapsedMs maxReturnsPerStageItem')
  return {
    maxEvents: boundedInteger(raw.maxEvents, 1, 1000),
    maxWorkUnits: boundedInteger(raw.maxWorkUnits, 1, 1_000_000_000),
    maxElapsedMs: boundedInteger(raw.maxElapsedMs, 1, 30 * 24 * 60 * 60 * 1000),
    maxReturnsPerStageItem: boundedInteger(raw.maxReturnsPerStageItem, 1, 2),
  }
}

function parseActors(value: unknown): Actors {
  const raw = fields(value, 'planner critic author reviewer owner adjudicator')
  const actors: Actors = {
    planner: label(raw.planner),
    critic: label(raw.critic),
    author: label(raw.author),
    reviewer: label(raw.reviewer),
    owner: label(raw.owner),
  }
  if (raw.adjudicator !== undefined) actors.adjudicator = label(raw.adjudicator)
  const identities = Object.values(actors)
  check(new Set(identities).size === identities.length, 'Workflow actors must have distinct IDs')
  return actors
}

function parseSource(value: unknown): Source {
  const raw = fields(value, 'id reference kind')
  return {
    id: label(raw.id),
    reference: label(raw.reference, 500),
    kind: choice(raw.kind, ['approved_rule', 'inference', 'implementation', 'measurement']),
  }
}

function parseMission(value: unknown): Mission {
  const raw = fields(value, 'id objective environment operations sources actors startedAt budget')
  const operations = labels(raw.operations)
  check(operations.length, 'A mission needs an operation in scope')
  const sources = entries(raw.sources, parseSource, 200)
  unique(sources, 'mission source')
  return {
    id: label(raw.id),
    objective: label(raw.objective, 500),
    environment: label(raw.environment),
    operations,
    sources,
    actors: parseActors(raw.actors),
    startedAt: instant(raw.startedAt),
    budget: budget(raw.budget),
  }
}

/** Validate the mission and journal before replaying any entries. */
export function parseWorkflow(value: unknown): WorkflowInput {
  const raw = fields(value, 'schemaVersion mission asOf events')
  check(raw.schemaVersion === 1, 'Expected API workflow schemaVersion 1')
  const events = entries(raw.events, parseEvent, 2500)
  unique(events, 'workflow event')
  return {
    schemaVersion: 1,
    mission: parseMission(raw.mission),
    events,
    ...(raw.asOf !== undefined && { asOf: instant(raw.asOf) }),
  }
}
