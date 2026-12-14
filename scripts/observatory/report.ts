import { execFileSync } from 'node:child_process'

import { loadCatalog } from './catalog.js'
import { groupHistory, loadMeasurements, readEngineering } from './history.js'
import type { Observatory } from './types.js'

/** Identify the checkout used by the measurements and the generated report. */
export function currentRevision(root: string) {
  return execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
  }).trim()
}

/** Build a reproducible read-only projection of the versioned registry. */
export function buildObservatory(root: string): Observatory {
  const catalog = loadCatalog(root)
  const history = loadMeasurements(root, catalog)
  const skills = catalog.map((skill) => ({
    ...skill,
    series: groupHistory(history.filter((entry) => entry.skill === skill.name)),
  }))
  return {
    generatedAt: new Date().toISOString(),
    revision: currentRevision(root),
    skills,
    engineering: readEngineering(root),
  }
}
