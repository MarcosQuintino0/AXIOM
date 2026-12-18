import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

/** Reads the checked-out commit from `.git` files, without running Git. */
export function readRevision(root: string): string | null {
  try {
    let gitDir = join(root, '.git')
    if (statSync(gitDir).isFile())
      gitDir = resolve(
        root,
        readFileSync(gitDir, 'utf8')
          .replace(/^gitdir:\s*/u, '')
          .trim(),
      )
    const commonFile = join(gitDir, 'commondir')
    const common = existsSync(commonFile)
      ? resolve(gitDir, readFileSync(commonFile, 'utf8').trim())
      : gitDir
    const head = readFileSync(join(gitDir, 'HEAD'), 'utf8').trim()
    const ref = /^ref:\s*(\S+)$/u.exec(head)?.[1]
    if (!ref) return /^[0-9a-f]{40,64}$/u.test(head) ? head : null
    for (const dir of [gitDir, common]) {
      if (existsSync(join(dir, ref))) return readFileSync(join(dir, ref), 'utf8').trim()
    }
    const packed = readFileSync(join(common, 'packed-refs'), 'utf8').split(/\r?\n/u)
    return packed.find((line) => line.endsWith(` ${ref}`))?.split(' ')[0] ?? null
  } catch {
    return null
  }
}
