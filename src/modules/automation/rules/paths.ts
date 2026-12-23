import { readdirSync } from 'node:fs'
import { join } from 'node:path'

import { safeEntry } from '../toolkit/files.js'

/**
 * Describe a project path without following links. The spelling must match the directory entries,
 * so that a case-insensitive file system cannot accept a link that breaks elsewhere.
 */
export function entryState(project: string, path: string): 'file' | 'missing' | 'unsafe' {
  try {
    const stats = safeEntry(project, path)
    if (!stats) return 'missing'
    if (!stats.isFile()) return 'unsafe'
  } catch (error) {
    if (!(error instanceof Error)) throw error
    return 'unsafe'
  }
  let current = project
  for (const part of path.split('/')) {
    if (!readdirSync(current).includes(part)) return 'missing'
    current = join(current, part)
  }
  return 'file'
}
