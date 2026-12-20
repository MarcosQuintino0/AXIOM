import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { collectMap } from '../engineering/map.js'
import type { Result } from '../gates/policy.js'
import { campaignHistory } from '../measurements/history.js'
import { buildOrbitGoals, unavailableStudies } from './goals/index.js'
import { buildObservatory, currentRevision } from './report.js'
import { renderObservatory } from './view/index.js'
import { campaignMeasurement } from './view/usage-data.js'

function reportFile(root: string) {
  return join(root, 'artifacts', 'dashboard', 'index.html')
}

/** Never leave an old approval in place if compilation or data loading fails. */
export function startDashboard(root: string) {
  mkdirSync(join(root, 'artifacts', 'dashboard'), { recursive: true })
  writeFileSync(
    reportFile(root),
    '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="color-scheme" content="dark"><title>QA Intelligence</title><h1>Validação incompleta</h1><p>Aguarde a conclusão do comando. Se ele terminou com erro, consulte o terminal e execute npm run dashboard novamente.</p></html>',
  )
  return currentRevision(root)
}

/** Read the bounded campaign sample. The optional usage projection aliases agents and models. */
export function measurements(root: string, includeUsage = false) {
  try {
    const { campaigns } = campaignHistory(join(root, 'artifacts', 'measurements', 'campaigns'))
    const dated = campaigns.filter((row) => row.startedAt !== null).slice(-5)
    const undated = campaigns.filter((row) => row.startedAt === null).slice(0, 5 - dated.length)
    return [...dated, ...undated].map((row) => campaignMeasurement(row, includeUsage))
  } catch {
    console.warn('Campaign history unavailable. Check the local measurement records.')
    return undefined
  }
}

/** Compose only fresh check results and the current graph. Product databases stay outside the report. */
export function buildDashboard(root: string, results: Result[], revision: string) {
  const data = buildObservatory(root)
  const map = collectMap(root)
  if (data.revision !== revision || map.revision !== revision)
    throw new Error('Revision changed while assembling dashboard')
  return renderObservatory(data, {
    goals: buildOrbitGoals(root),
    unavailableStudies: unavailableStudies(root),
    map,
    results,
    campaigns: measurements(root, true),
  })
}

/** Save the complete report only after the revision and evidence are checked. */
export function writeDashboard(root: string, results: Result[], revision: string) {
  const html = buildDashboard(root, results, revision)
  const file = reportFile(root)
  writeFileSync(file, html)
  console.log(file)
}
