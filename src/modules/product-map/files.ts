import { mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'

import { boundedText, safeRelative, scopedPath } from '../../context/safety.js'
import { checkOutput, writeArtifact } from '../../core/persistence/artifacts.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import { digest } from '../../core/shared/hash.js'
import { label } from './validation.js'

export const manifestBytes = 16 * 1024 * 1024

/** Source roots must be granted explicitly on the command line, never by the manifest. */
export function sourceRoots(grants: string[]) {
  const roots = new Map<string, string>()
  for (const grant of grants) {
    const split = grant.indexOf('=')
    const key = label(grant.slice(0, split))
    const folder = grant.slice(split + 1)
    check(
      split > 0 && isAbsolute(folder) && !roots.has(key),
      'Expected unique alias=absolute-directory grants',
    )
    roots.set(key, folder)
  }
  return roots
}

/** Require relative regular input paths, excluding generated state unless explicitly supported. */
export function relativeSource(value: unknown) {
  const path = safeRelative(value)
  check(path && !path.toLowerCase().startsWith('.qa/'), 'Expected a declared relative source path')
  return path
}

/** Read an explicit bounded JSON export under the QA root. */
export async function readMapJson(
  root: string,
  value: unknown,
  parse: (text: string) => unknown = JSON.parse,
): Promise<unknown> {
  const path = relativeSource(value)
  check(path.endsWith('.json'), 'Expected a JSON manifest')
  const file = await scopedPath(root, path)
  return parse(await boundedText(file, manifestBytes))
}

/** Stage a full export so that an interrupted PDF cannot replace the last complete snapshot. */
export function publishMap(
  root: string,
  identity: unknown,
  artifacts: Record<string, string | Uint8Array>,
) {
  let base = root
  checkOutput(base, true)
  for (const part of ['.qa', 'product-map', digest(JSON.stringify(identity)).slice(0, 20)]) {
    base = join(base, part)
    checkOutput(base, true)
    mkdirSync(base, { recursive: true, mode: 0o700 })
  }
  const temporary = mkdtempSync(join(base, '.building-'))
  const directory = temporary.replace(/\.building-([^/\\]+)$/, 'snapshot-$1')
  try {
    for (const [name, content] of Object.entries(artifacts))
      writeArtifact(join(temporary, name), content)
    renameSync(temporary, directory)
  } catch (error) {
    rmSync(temporary, { recursive: true, force: true })
    throw error
  }
  return { directory, files: Object.keys(artifacts) }
}
