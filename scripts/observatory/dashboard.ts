import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { collectMap } from '../engineering/map.js'
import type { Result } from '../gates/policy.js'
import { buildObservatory } from './report.js'
import { renderObservatory } from './view/index.js'

/** Compose only fresh check results and the current graph. Product databases stay outside the report. */
export function writeDashboard(root: string, results: Result[]) {
  const data = buildObservatory(root)
  const map = collectMap(root)
  if (data.revision !== map.revision) throw new Error('Revision changed while assembling dashboard')
  const html = renderObservatory(data, { map, results })
  const folder = join(root, 'artifacts', 'dashboard')
  mkdirSync(folder, { recursive: true })
  const file = join(folder, 'index.html')
  writeFileSync(file, html)
  console.log(file)
}
