import { readFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'

import { digest } from '../../../../core/shared/hash.js'
import { type DiffSource, versionDiff } from '../../shared/diff.js'
import { listFiles } from '../../shared/tree.js'

/** Binary assets a screen change often touches, which a text diff does not show. */
const ASSETS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.svg', '.ico'])
const FONTS = new Set(['.woff', '.woff2', '.ttf', '.otf'])
const OUTPUTS = ['dist', 'build', 'out', 'node_modules', 'logs']

function assets(folder: string): Map<string, string> {
  const files = listFiles(folder, { skip: OUTPUTS, isSource: (parents) => parents.includes('src') })
  return new Map(
    files
      .filter((file) => ASSETS.has(extname(file)) || FONTS.has(extname(file)))
      .map((file) => [file, digest(readFileSync(join(folder, file)))]),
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

const textDiff = (loaded: DiffSource, original: string, altered: string): string => {
  try {
    return versionDiff(loaded, original, altered)
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Não há diferença')) return ''
    throw error
  }
}

/** What differs between the two frontend folders. Throws when nothing does. */
export function frontendChange(loaded: DiffSource, original: string, altered: string): string {
  const folder = (name: string) => resolve(loaded.cwd, loaded.mission.versoes[name]!.pasta)
  const binary = assetChanges(folder(original), folder(altered))
  const text = textDiff(loaded, original, altered)
  if (!text && !binary.length)
    throw new Error(
      `Não há diferença de código, configuração ou imagem entre "${original}" e "${altered}". Aponte a versão alterada para a cópia que tem a mudança.`,
    )
  return text + (binary.length ? binary.join('\n') + '\n' : '')
}
