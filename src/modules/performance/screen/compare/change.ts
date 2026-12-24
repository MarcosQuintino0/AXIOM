import { readFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'

import { digest } from '../../../../core/shared/hash.js'
import {
  type DiffSource,
  diffVersions,
  keepsOutputNames,
  leftOutWarning,
  nothingToCompare,
} from '../../shared/diff.js'
import { listFiles } from '../../shared/tree.js'

/** Binary assets a screen change often touches, which a text diff does not show. */
const ASSETS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.svg', '.ico'])
const FONTS = new Set(['.woff', '.woff2', '.ttf', '.otf'])
const OUTPUTS = ['target', 'dist', 'build', 'out', 'coverage', 'node_modules', 'logs']

const isAsset = (file: string) => ASSETS.has(extname(file)) || FONTS.has(extname(file))

function assets(folder: string): Map<string, string> {
  const files = listFiles(folder, { skip: OUTPUTS, isSource: keepsOutputNames(folder) })
  return new Map(
    files.filter(isAsset).map((file) => [file, digest(readFileSync(join(folder, file)))]),
  )
}

function assetChanges(before: string, after: string): string[] {
  const [old, changed] = [assets(before), assets(after)]
  const names = [...new Set([...old.keys(), ...changed.keys()])].sort()
  return names
    .filter((name) => old.get(name) !== changed.get(name))
    .map((name) => {
      const what = !old.has(name) ? 'added' : !changed.has(name) ? 'removed' : 'changed'
      return `Binary file ${what}: ${name} ${(changed.get(name) ?? old.get(name)!).slice(0, 16)}`
    })
}

/**
 * What differs between the two frontend folders. Throws when nothing that can be compared does;
 * `warn` hears about other files that change too.
 */
export function frontendChange(
  loaded: DiffSource,
  original: string,
  altered: string,
  warn?: (message: string) => void,
): string {
  const folder = (name: string) => resolve(loaded.cwd, loaded.mission.versoes[name]!.pasta)
  const binary = assetChanges(folder(original), folder(altered))
  const { text, leftOut } = diffVersions(loaded, original, altered)
  // Images and fonts are told apart by their digest, so they are not left out.
  const others = leftOut.filter((file) => !isAsset(file))
  if (!text && !binary.length)
    throw nothingToCompare(original, altered, others, 'código, configuração ou imagem')
  if (others.length) warn?.(leftOutWarning(others))
  return text + (binary.length ? binary.join('\n') + '\n' : '')
}
