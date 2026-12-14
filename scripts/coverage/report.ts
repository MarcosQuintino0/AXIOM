import { type SourceChange, sourceChanges } from './changes.js'
import { coverageIndex, measureFile } from './measurement.js'

/** Thresholds shared by the source and engineering profiles. */
export const targets = { lines: 90, branches: 85 }

interface Counts {
  covered: number
  total: number
}

interface FileResult {
  path: string
  previous?: string
  kind: SourceChange['kind']
  changedLines: number
  status: 'measured' | 'unavailable' | 'asset' | 'no-added-lines' | 'deleted'
  measurement?: ReturnType<typeof measureFile>
  error?: string
}

function metric(files: FileResult[], key: keyof typeof targets) {
  const counts: Counts = { covered: 0, total: 0 }
  for (const file of files) {
    const value = file.measurement?.[key]
    if (value) {
      counts.covered += value.covered
      counts.total += value.total
    }
  }
  const { covered, total } = counts
  const target = targets[key]
  return {
    ...counts,
    target,
    percent: total ? Math.floor((covered * 10000) / total) / 100 : null,
    meetsTarget: total ? covered * 100 >= target * total : null,
  }
}

function failure(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

function assess(
  change: SourceChange,
  getIndex: () => ReturnType<typeof coverageIndex>,
): FileResult {
  const { lines, binary, ...source } = change
  const file = { ...source, changedLines: lines.length }
  if (change.kind === 'deleted') return { ...file, status: 'deleted' }
  if (!/\.[cm]?[jt]sx?$/i.test(file.path)) return { ...file, status: 'asset' }
  if (binary) return { ...file, status: 'unavailable', error: 'Binary source has no line mapping' }
  if (!lines.length) return { ...file, status: 'no-added-lines' }
  try {
    const raw = getIndex().get(change.path)
    if (!raw) throw new Error('No coverage for changed source')
    const measurement = measureFile(raw, lines)
    if (measurement.lines.unmapped.length)
      return {
        ...file,
        status: 'unavailable',
        measurement,
        error: 'Changed lines absent from the statement map',
      }
    return { ...file, status: 'measured', measurement }
  } catch (error) {
    return { ...file, status: 'unavailable', error: failure(error) }
  }
}

function outcome(
  lines: ReturnType<typeof metric>,
  branches: ReturnType<typeof metric>,
  errors: string[],
) {
  if (errors.length) return 'unavailable'
  if (lines.meetsTarget === false || branches.meetsTarget === false) return 'below-target'
  if (!lines.total && !branches.total) return 'not-applicable'
  return 'passed'
}

function profile(files: FileResult[], errors: string[]) {
  const lines = metric(files, 'lines')
  const branches = metric(files, 'branches')
  return { lines, branches, status: outcome(lines, branches, errors) }
}

function reviewSignals(files: FileResult[]) {
  return files.flatMap((file) => {
    const branches = file.measurement?.branches
    if (!branches?.total || branches.covered * 100 >= 70 * branches.total) return []
    return [
      file.path +
        ' · ' +
        branches.covered +
        '/' +
        branches.total +
        ' changed branches' +
        (branches.total < 5 ? ' (small sample)' : ''),
    ]
  })
}

/** Report missing evidence explicitly without treating a documentation-only diff as a failure. */
export function coverageReport(
  root: string,
  revision: string | undefined,
  input = 'coverage/coverage-final.json',
) {
  let base: string | null = null
  let head: string | null = null
  let files: FileResult[] = []
  const errors: string[] = []
  try {
    const changes = sourceChanges(root, revision)
    base = changes.base
    head = changes.head
    let index: ReturnType<typeof coverageIndex> | undefined
    const getIndex = () => (index ??= coverageIndex(root, input))
    files = changes.changes.map((change) => assess(change, getIndex))
    for (const file of files) if (file.error) errors.push(file.path + ': ' + file.error)
  } catch (error) {
    errors.push(failure(error))
  }
  const source = profile(
    files.filter((file) => file.path.startsWith('src/')),
    errors,
  )
  const engineering = profile(
    files.filter((file) => file.path.startsWith('scripts/')),
    errors,
  )
  const status =
    [source.status, engineering.status].find(
      (value) => value === 'unavailable' || value === 'below-target',
    ) ??
    (source.status === 'passed' || engineering.status === 'passed' ? 'passed' : 'not-applicable')
  return {
    schema: 1,
    base,
    head,
    input,
    ...source,
    status,
    engineering,
    review: reviewSignals(files),
    files,
    errors,
  }
}
