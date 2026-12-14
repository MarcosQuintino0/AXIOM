import { execFileSync } from 'node:child_process'

import { loadCatalog } from './catalog.js'
import { groupHistory, loadMeasurements, readEngineering } from './history.js'
import type { Observatory } from './types.js'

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
    revision: execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
    }).trim(),
    skills,
    engineering: readEngineering(root),
  }
}
