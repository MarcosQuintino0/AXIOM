import { isRecord } from '../../../src/contracts/record.js'

export type Mode = 'analysis' | 'execution'
type Base = { id: string; mission: string }

/** Result of the single `product` call; `manuals` lists the workflow origins. */
export type PrepareFact = Base & {
  kind: 'prepare'
  mode: Mode
  manuals: readonly string[]
  executionStarted: boolean
}
export type ResumeFact = Base & { kind: 'resume'; chargesAgain: boolean; executionStarted: boolean }
export type RunFact = Base & { kind: 'run'; run: string; accepted: boolean }
/** Operation submitted inside a run; a refused action produces no version. */
export type ActionFact = Base & {
  kind: 'action'
  insideRun: boolean
  run: string
  entity: string
  accepted: boolean
  version: number | null
}
/** Read of the entity changed by `action`, with the version it observed. */
export type RereadFact = Base & { kind: 'reread'; action: string; entity: string; version: number }

/** Opaque fact recorded by the bridge; ids are compared, never interpreted. */
export type WorkflowFact =
  | PrepareFact
  | ResumeFact
  | (Base & { kind: 'manual'; origin: string })
  | (Base & { kind: 'orient' })
  | RunFact
  | (Base & { kind: 'guidance'; run: string })
  | ActionFact
  | (Base & { kind: 'control'; action: string })
  | RereadFact
  | (Base & { kind: 'close'; sealed: boolean })

type Fields = Record<string, unknown>
function text(record: Fields, key: string): string | null {
  const value = record[key]
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/.test(value)
    ? value
    : null
}

function flag(record: Fields, key: string): boolean | null {
  const value = record[key]
  return typeof value === 'boolean' ? value : null
}

function version(record: Fields, key: string): number | null {
  const value = record[key]
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}

function textList(value: unknown): string[] | null {
  if (!Array.isArray(value)) {
    return null
  }
  const list: unknown[] = value
  const items = list.filter(
    (item): item is string =>
      typeof item === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/.test(item),
  )
  return items.length === list.length ? items : null
}

function parsePrepare(record: Fields, base: Base): PrepareFact | null {
  const mode = record['mode']
  const manuals = textList(record['manuals'])
  const executionStarted = flag(record, 'executionStarted')
  const known = mode === 'analysis' || mode === 'execution'
  if (!known || manuals === null || executionStarted === null) {
    return null
  }
  return { ...base, kind: 'prepare', mode, manuals, executionStarted }
}

function parseResume(record: Fields, base: Base): ResumeFact | null {
  const chargesAgain = flag(record, 'chargesAgain')
  const executionStarted = flag(record, 'executionStarted')
  if (chargesAgain === null || executionStarted === null) {
    return null
  }
  return { ...base, kind: 'resume', chargesAgain, executionStarted }
}

function parseRun(record: Fields, base: Base): RunFact | null {
  const run = text(record, 'run')
  const accepted = flag(record, 'accepted')
  return run === null || accepted === null ? null : { ...base, kind: 'run', run, accepted }
}

function parseAction(record: Fields, base: Base): ActionFact | null {
  if ('insideRun' in record && typeof record['insideRun'] !== 'boolean') return null
  const run = text(record, 'run')
  const entity = text(record, 'entity')
  const accepted = flag(record, 'accepted')
  if (accepted === false && record['version'] !== null) return null
  const produced = accepted === true ? version(record, 'version') : null
  if (run === null || entity === null || accepted === null || (accepted && produced === null)) {
    return null
  }
  return {
    ...base,
    kind: 'action',
    insideRun: record['insideRun'] === true,
    run,
    entity,
    accepted,
    version: produced,
  }
}

function parseReread(record: Fields, base: Base): RereadFact | null {
  const action = text(record, 'action')
  const entity = text(record, 'entity')
  const observed = version(record, 'version')
  if (action === null || entity === null || observed === null) {
    return null
  }
  return { ...base, kind: 'reread', action, entity, version: observed }
}

function parseSingle(record: Fields, base: Base): WorkflowFact | null {
  const kind = record['kind']
  const origin = text(record, 'origin')
  const run = text(record, 'run')
  const action = text(record, 'action')
  const sealed = flag(record, 'sealed')
  if (kind === 'manual' && origin !== null) {
    return { ...base, kind, origin }
  }
  if (kind === 'guidance' && run !== null) {
    return { ...base, kind, run }
  }
  if (kind === 'control' && action !== null) {
    return { ...base, kind, action }
  }
  if (kind === 'close' && sealed !== null) {
    return { ...base, kind, sealed }
  }
  return kind === 'orient' ? { ...base, kind } : null
}

/** Validates one external fact at runtime; returns null when a field is missing or mistyped. */
function parse(value: unknown): WorkflowFact | null {
  if (!isRecord(value)) {
    return null
  }
  const id = text(value, 'id')
  const mission = text(value, 'mission')
  if (id === null || mission === null) {
    return null
  }
  const base = { id, mission }
  switch (value['kind']) {
    case 'prepare':
      return parsePrepare(value, base)
    case 'resume':
      return parseResume(value, base)
    case 'run':
      return parseRun(value, base)
    case 'action':
      return parseAction(value, base)
    case 'reread':
      return parseReread(value, base)
    default:
      return parseSingle(value, base)
  }
}

/** Reject extra fields without copying the submitted names into diagnostics. */
export function parseWorkflowFact(value: unknown): WorkflowFact | null {
  if (!isRecord(value)) return null
  const parsed = parse(value)
  if (!parsed || Object.keys(value).some((key) => !Object.hasOwn(parsed, key))) return null
  return parsed
}
