/** Automatic comparison of the sources with the last reading. No agent takes part in it. */
import { digest } from '../../../core/shared/hash.js'
import { marksOf, type Material } from './derive.js'
import type { CoverageMap, WatchGroup } from './model.js'
import { declaredVersion, type SourceFile } from './sources.js'

export interface Change {
  key: string
  title: string
  group: WatchGroup
  kind: 'changed' | 'added' | 'removed'
}
export interface Check {
  changes: Change[]
  /** Version that the product declares now, when it is not the one of the map. */
  version: string
}

const order = { rules: 0, code: 1, tests: 2 }

/** What is different from the last reading. A source that could not be read is not a change. */
export function compareSources(map: CoverageMap, material: Material): Check {
  const now = marksOf(material, map.picked)
  const unread = new Set(material.unread)
  const changes: Change[] = []
  for (const [key, { title, group, digest: seen }] of Object.entries(now)) {
    const before = map.files[key]
    if (before?.digest === seen) continue
    changes.push({ key, title, group, kind: before ? 'changed' : 'added' })
  }
  for (const [key, { title, group }] of Object.entries(map.files))
    if (!now[key] && !unread.has(key)) changes.push({ key, title, group, kind: 'removed' })
  const declared = declaredVersion(material.files)
  return {
    changes: changes.toSorted((a, b) => order[a.group] - order[b.group]),
    version: declared === map.version ? '' : declared,
  }
}

/** Digest of everything that draws a screen, to tell when a picture became old. */
export const codeDigest = (files: readonly SourceFile[]) =>
  digest(
    files
      .filter((file) => file.kind === 'frontend' || file.kind === 'script')
      .map((file) => `${file.key}=${file.digest}`)
      .toSorted()
      .join('\n'),
  )
