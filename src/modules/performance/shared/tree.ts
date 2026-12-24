import { readdirSync } from 'node:fs'
import { join } from 'node:path'

/** Folders that never hold anything of the product. */
const TOOLING = ['.git', 'node_modules', '.gradle', '.idea', '.runtime', '.qa']

export interface TreeRules {
  /** Folder names left out, such as build outputs. Tooling folders are always left out. */
  skip: readonly string[]
  /**
   * True when the folders above are source code, where "build", "out" or "target" are ordinary
   * package names and must not be skipped.
   */
  isSource: (parents: readonly string[]) => boolean
}

/** Inside `src/main`, the layout of Java projects. */
export const inMainSources = (parents: readonly string[]): boolean =>
  parents.some((part, index) => part === 'src' && parents[index + 1] === 'main')

/** Files below a folder, as sorted relative paths with forward slashes. Links are not followed. */
export function listFiles(root: string, rules: TreeRules): string[] {
  const visit = (parents: string[]): string[] =>
    readdirSync(join(root, ...parents), { withFileTypes: true }).flatMap((entry) => {
      const path = [...parents, entry.name]
      if (entry.isFile()) return [path.join('/')]
      const skipped =
        TOOLING.includes(entry.name) ||
        (!rules.isSource(parents) && rules.skip.includes(entry.name))
      return entry.isDirectory() && !skipped ? visit(path) : []
    })
  return visit([]).sort()
}
