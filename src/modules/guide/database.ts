import { redact } from '../../context/safety.js'
import { type ExperimentStep, isRecord } from '../../contracts/planning.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import type { Mission, RunContext } from '../../core/types.js'
import { verified } from '../planning.js'
import type { GuideDatabase } from './types.js'

const invalidRead = 'Indique uma consulta SQLite autorizada e executada'

function readLink(link: unknown) {
  const keys = ['run', 'step', 'idColumn']
  check(
    isRecord(link) &&
      Object.keys(link).every((key) => keys.includes(key)) &&
      typeof link.step === 'number' &&
      Number.isSafeInteger(link.step) &&
      link.step > 0,
    'Em guide.database informe run e step da leitura',
  )
  return { runId: link.run, stepNumber: link.step, idColumn: link.idColumn }
}

function selectedColumns(input: unknown, allowed: readonly string[]): string[] {
  check(Array.isArray(input), invalidRead)
  const columns: readonly unknown[] = input
  check(
    columns.every(
      (column): column is string => typeof column === 'string' && allowed.includes(column),
    ),
    invalidRead,
  )
  return [...columns]
}

function readSelection(
  step: ExperimentStep | undefined,
  database: NonNullable<Mission['database']>,
) {
  const table = step?.table
  check(step?.action === 'database' && typeof table === 'string', invalidRead)
  const allowed = database.tables?.[table]
  check(Array.isArray(allowed), invalidRead)

  const columns = selectedColumns(step.columns, allowed)
  const where = step.where
  check(where && typeof where === 'object', invalidRead)
  const filters = Object.keys(where)
  check(
    filters.every((column) => allowed.includes(column)),
    invalidRead,
  )
  return { table, columns, filters, limit: typeof step.limit === 'number' ? step.limit : 10 }
}

function readEvidence(scope: RunContext, { runId, stepNumber }: ReturnType<typeof readLink>) {
  const { mission, state, dir } = scope
  const run = state.runs.find((entry) => entry.id === runId)
  check(
    mission.database &&
      run?.resultHash &&
      !run.incompleteNetwork &&
      ['passed', 'failed'].includes(run.status),
    'Leitura de banco ausente ou não autorizada',
  )
  const plan = verified(dir, run, 'plan')
  const result = verified(dir, run, 'result')
  const observation = result.observations?.find(
    (entry) => entry.step === stepNumber && entry.action === 'database',
  )
  const value = observation?.value
  const selection = readSelection(plan.steps[stepNumber - 1], mission.database)
  check(
    isRecord(value) &&
      Array.isArray(value.rows) &&
      (!result.error || stepNumber < result.error.step),
    invalidRead,
  )
  const rows: unknown[] = value.rows
  return { run, selection, rows, hasMore: Boolean(value.hasMore) }
}

function safeIds(value: unknown, columns: readonly string[], rows: readonly unknown[]) {
  if (value === undefined) return { idColumn: undefined, ids: [] }
  check(
    typeof value === 'string' &&
      columns.includes(value) &&
      /^(id|codigo|code|[a-z0-9_]+_id)$/i.test(value),
    'idColumn deve indicar um identificador sintético selecionado',
  )
  const ids = rows.slice(0, 3).map((row) => {
    const id = isRecord(row) ? row[value] : undefined
    check(
      Number.isSafeInteger(id) || (typeof id === 'string' && /^[\w-]{1,48}$/.test(id)),
      'Omita idColumn para identificadores não exibíveis',
    )
    return redact(String(id))
  })
  return { idColumn: value, ids }
}

/** Describe an authorized database observation without rereading the database. */
export function guideDatabase(context: RunContext, input: unknown): GuideDatabase {
  if (input === undefined)
    return { status: context.mission.database ? 'not-linked' : 'not-authorized' }
  const link = readLink(input)
  const { run, selection, rows, hasMore } = readEvidence(context, link)
  return {
    status: rows.length ? 'found' : 'empty',
    run: run.id,
    step: link.stepNumber,
    at: run.started,
    ...selection,
    count: rows.length,
    hasMore,
    ...safeIds(link.idColumn, selection.columns, rows),
  }
}
