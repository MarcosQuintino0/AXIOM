/**
 * Locates the single source of each skill. Operational and restricted skills live in `skills/`;
 * internal engineering skills live in `engineering-skills/`. Both roots keep the same depth, so
 * relative links inside a manual stay valid in either root and in the public `skills/<name>` path.
 */
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

/** Source roots, in lookup order. The public distribution path is always `skills/<name>`. */
const SKILL_ROOTS = ['skills', 'engineering-skills'] as const

export type SkillRoot = (typeof SKILL_ROOTS)[number]

export interface SkillSource {
  name: string
  /** Root that holds the original, relative to the checkout. */
  root: SkillRoot
  /** Original folder, relative to the checkout, with forward slashes. */
  folder: string
}

function folders(root: string, base: SkillRoot): SkillSource[] {
  const path = join(root, base)
  if (!existsSync(path)) return []
  return readdirSync(path, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({ name: entry.name, root: base, folder: `${base}/${entry.name}` }))
}

/**
 * Lists every skill folder in all source roots, sorted by name.
 * Throws when the same name exists in more than one root, because each skill has one original.
 */
export function listSkillSources(root: string): SkillSource[] {
  const seen = new Map<string, SkillSource>()
  for (const source of SKILL_ROOTS.flatMap((base) => folders(root, base))) {
    const previous = seen.get(source.name)
    if (previous)
      throw new Error(
        `Skill ${source.name} has more than one source: ${previous.folder}, ${source.folder}`,
      )
    seen.set(source.name, source)
  }
  return [...seen.values()].sort((left, right) => left.name.localeCompare(right.name, 'en'))
}

/** Lists skill names across all source roots, sorted. */
export function listSkillNames(root: string): string[] {
  return listSkillSources(root).map((source) => source.name)
}

/**
 * Returns the absolute folder of a skill original, looking in every source root.
 * Falls back to `skills/<name>` so callers keep their existing "file not found" errors.
 */
export function skillFolder(root: string, name: string): string {
  const matches = SKILL_ROOTS.filter((candidate) => existsSync(join(root, candidate, name)))
  if (matches.length > 1) throw new Error(name + ' has more than one source')
  const [base] = matches
  return join(root, base ?? 'skills', name)
}

/** Maps a source path to its public distribution path (`engineering-skills/x` becomes `skills/x`). */
export function distributionPath(path: string): string {
  return path.startsWith('engineering-skills/')
    ? `skills/${path.slice('engineering-skills/'.length)}`
    : path
}
