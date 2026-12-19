import { mkdirSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

import { loadData } from '../validation.js'
import { buildReport } from './compare.js'
import { importRecords, readStore, storeLegacy } from './ledger.js'
import { importLegacy } from './legacy.js'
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
  return args.slice(1).join('').trim() || null
}

/** Handle `measure -- missions <action>`. Paths are resolved from the repository root. */
export function runMissions(root: string, args: string[]): unknown {
  const [action, file] = args
  const folder = missionFolder(root)
  if (action === 'import' && file && args.length === 2)
    return importRecords(folder, loadData(resolve(root, file)))
  if (action === 'legacy' && file && args.length === 2) {
    const summary = importLegacy(basename(file.replaceAll('\\', '/')), resolve(root, file))
    return {
      status: storeLegacy(folder, summary),
      decision: summary.decision,
      criteria: summary.criteria,
    }
  }
  const arm = requestedArm(args)
  if (arm !== null && args.length <= 2) {
    if (action === 'report') return buildReport(readStore(folder), arm)
    if (action === 'dashboard') return { file: writeMissionPanel(root, arm) }
  }
  throw new Error(
    'Use measure -- missions import <records.json>, legacy <result.md>, report [arm] or dashboard [arm].',
  )
}
