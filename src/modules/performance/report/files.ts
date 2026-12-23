import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import path from 'node:path'

const buildOutput = new Set(['target', 'build', 'dist', 'out', 'coverage'])
const secretFiles = /\.(?:pem|key|pfx|p12|jks|kdbx)$/i
const sizeLimit = 2 * 1024 * 1024

/** Resolve `relative` inside `root`, following links; null when it is missing or escapes. */
export async function insideFile(root: string, relative: string): Promise<string | null> {
  if (!relative || path.isAbsolute(relative)) return null
  try {
    const base = await realpath(root)
    const target = await realpath(path.resolve(base, relative))
    const step = path.relative(base, target)
    const escapes = step === '..' || step.startsWith(`..${path.sep}`) || path.isAbsolute(step)
    return !escapes && (await stat(target)).isFile() ? target : null
  } catch {
    return null
  }
}

/** Text of a small text file, or null for binary and oversized files. */
export async function readText(file: string): Promise<string | null> {
  if ((await stat(file)).size > sizeLimit) return null
  const text = await readFile(file, 'utf8')
  return text.includes('\0') ? null : text
}

/** Lines of a text, without line terminators. */
export function lines(text: string): string[] {
  return text.split(/\r?\n/)
}

/** Under `src/` the same names are ordinary packages, such as `adapter/out` in Java. */
function skipped(parent: string, name: string): boolean {
  if (name === 'node_modules') return true
  return buildOutput.has(name) && !parent.split('/').includes('src')
}

async function listFiles(root: string, relative: string): Promise<string[]> {
  const entries = await readdir(path.join(root, relative), { withFileTypes: true })
  const found: string[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.') || secretFiles.test(entry.name)) continue
    const name = relative ? `${relative}/${entry.name}` : entry.name
    if (entry.isFile()) found.push(name)
    else if (entry.isDirectory() && !skipped(relative, entry.name))
      found.push(...(await listFiles(root, name)))
  }
  return found
}

/**
 * Every `path:line` of the sources that contains `text` (literal, case sensitive). Hidden entries,
 * build output, dependencies, binaries, key files and symbolic links are not searched.
 */
export async function searchSources(sources: readonly string[], text: string): Promise<string[]> {
  const hits = new Set<string>()
  for (const source of sources) {
    for (const file of await listFiles(source, '')) {
      const content = await readText(path.join(source, file))
      if (content === null || !content.includes(text)) continue
      lines(content).forEach((line, index) => {
        if (line.includes(text)) hits.add(`${file}:${index + 1}`)
      })
    }
  }
  return [...hits].sort()
}
