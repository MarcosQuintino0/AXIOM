import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { requireThat } from '../../src/core/shared/assertions.js'

const folder = 'quality/integrity-reviews'

function list(file: string): unknown[] {
  const input: unknown = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  requireThat(Array.isArray(input), 'Expected an array of integrity reviews in ' + file)
  return input
}

function deliveries(directory: string) {
  if (!existsSync(directory)) return []
  return readdirSync(directory, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((entry) => {
      requireThat(
        entry.isFile() && /^[a-z0-9]+(?:-[a-z0-9]+)*\.json$/.test(entry.name),
        'Invalid integrity review file: ' + entry.name,
      )
      return join(directory, entry.name)
    })
}

/**
 * Join the reviews written for one base: the single file `<sha>.json` and one file per delivery
 * in `<sha>/<subject>.json`. Repeated identifiers are refused later by the enforcement.
 */
export function readReviews(root: string, sha: string): unknown[] {
  if (!sha) return []
  const single = join(root, folder, sha + '.json')
  const files = [...(existsSync(single) ? [single] : []), ...deliveries(join(root, folder, sha))]
  return files.flatMap(list)
}
