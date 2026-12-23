import { safeRelative } from '../../../../context/safety.js'
import { readBytes } from '../../toolkit/files.js'
import type { MaintenanceContext } from '../model.js'
import type { MaintenanceItem } from '../reports.js'
import { compareText } from '../view.js'
import { BUDGETS, type Budgets, omission } from './budgets.js'

type FileRole = 'rule-source' | 'changed-file' | 'direct-spec' | 'related'

type Measured =
  { bytes: number } | { problem: 'missing' | 'unreadable' | 'outside-project-or-private' }

export type Measure = (path: string) => Measured

/** Read sizes from the suite once. Linked, absolute or parent paths are never followed. */
export function fileMeter(project: string): Measure {
  const known = new Map<string, Measured>()
  const read = (path: string): Measured => {
    if (path.split(/[\\/]/u).includes('..') || safeRelative(path) !== path)
      return { problem: 'outside-project-or-private' }
    try {
      const bytes = readBytes(project, path)
      return bytes ? { bytes: bytes.length } : { problem: 'missing' }
    } catch (error) {
      if (!(error instanceof Error)) throw error
      const linked = error.message.startsWith('Linked')
      return { problem: linked ? 'outside-project-or-private' : 'unreadable' }
    }
  }
  return (path) => {
    const result = known.get(path) ?? read(path)
    known.set(path, result)
    return result
  }
}

/** Files of one item in reading order: rule sources, changed files, direct specs and the rest. */
function wanted(context: MaintenanceContext, item: MaintenanceItem) {
  const codes = new Set(item.rules.map(({ code }) => code))
  const groups: [FileRole, string[]][] = [
    [
      'rule-source',
      context.catalog.rules
        .filter(({ code }) => codes.has(code))
        .flatMap(({ source }) => source.path ?? []),
    ],
    ['changed-file', item.files],
    ['direct-spec', item.cases.filter(({ reach }) => reach === 'direct').map(({ spec }) => spec)],
    ['related', [...item.context, ...item.cases.map(({ spec }) => spec)]],
  ]
  const roles = new Map<string, FileRole>()
  for (const [role, paths] of groups)
    for (const path of [...paths].sort(compareText)) if (!roles.has(path)) roles.set(path, role)
  return [...roles].map(([path, role]) => ({ path, role }))
}

interface Sized {
  path: string
  role: FileRole
  bytes: number
}

function select(available: Sized[], optional: number, budgets: Budgets) {
  const mandatory = available.filter(({ role }) => role !== 'related')
  let total = mandatory.reduce((sum, { bytes }) => sum + bytes, 0)
  const kept = new Set(mandatory)
  const cut = { list: new Array<string>(), file: new Array<string>(), total: new Array<string>() }
  let count = 0
  for (const file of available) {
    if (file.role !== 'related') continue
    if (count >= optional) cut.list.push(file.path)
    else if (file.bytes > budgets.fileBytes) cut.file.push(file.path)
    else if (total + file.bytes > budgets.contextBytes) cut.total.push(file.path)
    else {
      kept.add(file)
      total += file.bytes
      count += 1
    }
  }
  return { listed: available.filter((file) => kept.has(file)), total, cut }
}

/**
 * Plan what to open for one item. Mandatory files are always listed; only related files are cut.
 * `optional` limits how many related files are listed.
 */
export function planFiles(
  context: MaintenanceContext,
  item: MaintenanceItem,
  measure: Measure,
  optional: number = BUDGETS.optionalFiles,
) {
  const available: Sized[] = []
  const unavailable: { path: string; reason: string }[] = []
  for (const { path, role } of wanted(context, item)) {
    const result = measure(path)
    if ('problem' in result) unavailable.push({ path, reason: result.problem })
    else available.push({ path, role, bytes: result.bytes })
  }
  const { listed, total, cut } = select(available, optional, BUDGETS)
  const mandatory = listed.filter(({ role }) => role !== 'related')
  return {
    files: listed.map((file, index) => ({ order: index + 1, ...file })),
    unavailable,
    contextBytes: total,
    largestFileBytes: Math.max(0, ...listed.map(({ bytes }) => bytes)),
    /** Whether what cannot be cut already breaks a budget. */
    needsSplit:
      total > BUDGETS.contextBytes || mandatory.some(({ bytes }) => bytes > BUDGETS.fileBytes),
    omitted: [
      ...omission('files', cut.list, 'list-budget'),
      ...omission('files', cut.file, 'file-budget'),
      ...omission('files', cut.total, 'context-budget'),
    ],
  }
}
