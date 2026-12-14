import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { collectMap } from '../engineering/map.js'
import type { Result } from '../gates/policy.js'
import { campaignHistory } from '../measurements/history.js'
import { buildObservatory, currentRevision } from './report.js'
import { renderObservatory } from './view/index.js'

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

/** Include only aggregate campaign data and distinguish missing measurements from invalid files. */
export function measurements(root: string) {
  try {
    const { campaigns } = campaignHistory(join(root, 'artifacts', 'measurements', 'campaigns'))
    const dated = campaigns.filter((row) => row.startedAt !== null).slice(-5)
    const undated = campaigns.filter((row) => row.startedAt === null).slice(0, 5 - dated.length)
    return [...dated, ...undated].map(({ startedAt, durationMs, tokens, distinct }) => ({
      startedAt,
      durationMs,
      tokens,
      distinct,
    }))
  } catch {
    console.warn('Campaign history unavailable. Check the local measurement records.')
    return undefined
  }
}

/** Compose only fresh check results and the current graph. Product databases stay outside the report. */
export function writeDashboard(root: string, results: Result[], revision: string) {
  const data = buildObservatory(root)
  const map = collectMap(root)
  if (data.revision !== revision || map.revision !== revision)
    throw new Error('Revision changed while assembling dashboard')
  const html = renderObservatory(data, { map, results, campaigns: measurements(root) })
  const file = reportFile(root)
  writeFileSync(file, html)
  console.log(file)
}
