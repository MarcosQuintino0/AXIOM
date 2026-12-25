import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

// Tests approved before the project was renamed import the former package and never change.
export const packages = ['axiom-qa', 'qa-intelligence'] as const
export type Package = (typeof packages)[number]

/**
 * Name that a generated test must import: the installation nearest to the QA project wins, so a
 * package in a parent folder of this computer never replaces the one the project declares.
 */
export function installedPackage(root: string): Package {
  const folders = createRequire(join(root, 'package.json')).resolve.paths(packages[0]) ?? []
  for (const folder of folders)
    for (const name of packages) if (existsSync(join(folder, name, 'package.json'))) return name
  return packages[0]
}
