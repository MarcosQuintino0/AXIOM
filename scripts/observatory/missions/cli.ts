import { mkdirSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

import { loadData } from '../validation.js'
import { buildReport } from './compare.js'
import { importRecords, readStore, storeLegacy } from './ledger.js'
import { importLegacy } from './legacy.js'
import { reconcileSeries } from './reconcile.js'
import { renderMissions } from './view.js'

/** Private mission records stay under the ignored artifacts folder, outside the distribution. */
export function missionFolder(root: string): string {
  return join(root, 'artifacts', 'measurements', 'missions')
}

/**
 * Write the mission panel next to the skills observatory and return its path. An optional
 * reference arm compares every version with that arm inside its own series.
 */
export function writeMissionPanel(root: string, reference?: string): string {
  const output = join(root, 'artifacts', 'observatory')
  mkdirSync(output, { recursive: true })
  const file = join(output, 'missions.html')
  try {
    writeFileSync(file, renderMissions(buildReport(readStore(missionFolder(root)), reference)))
  } catch (cause) {
    writeFileSync(
      file,
      '<!doctype html><meta charset="utf-8"><title>Invalid mission record</title><p>Histórico indisponível. Confira os registros de missão indicados no terminal.</p>',
    )
    throw cause
  }
  return file
}

/** Undefined keeps the default adjacent comparison; null marks a blank reference arm. */
function requestedArm(args: string[]): string | null | undefined {
  if (args.length !== 2) return undefined
  return args[1]?.trim() || null
}

const fileActions = ['import', 'legacy', 'reconcile']

/** Actions that read one file. `reconcile` only reads the ledger and never writes to it. */
function runFileAction(root: string, action: string, file: string): unknown {
  const folder = missionFolder(root)
  const path = resolve(root, file)
  if (action === 'import') return importRecords(folder, loadData(path))
  if (action === 'reconcile') return reconcileSeries(readStore(folder), loadData(path))
  const summary = importLegacy(basename(file.replaceAll('\\', '/')), path)
  return {
    status: storeLegacy(folder, summary),
    decision: summary.decision,
    criteria: summary.criteria,
  }
}

/** Handle `measure -- missions <action>`. Paths are resolved from the repository root. */
export function runMissions(root: string, args: string[]): unknown {
  const [action, file] = args
  if (action && file && args.length === 2 && fileActions.includes(action))
    return runFileAction(root, action, file)
  const folder = missionFolder(root)
  const arm = requestedArm(args)
  if (arm !== null && args.length <= 2) {
    if (action === 'report') return buildReport(readStore(folder), arm)
    if (action === 'dashboard') return { file: writeMissionPanel(root, arm) }
  }
  throw new Error(
    'Use measure -- missions import <records.json>, legacy <result.md>, reconcile <file.json>,' +
      ' report [arm] or dashboard [arm].',
  )
}
