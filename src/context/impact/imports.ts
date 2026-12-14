import path from 'node:path'

const translatedExtensions: Readonly<Record<string, readonly string[]>> = {
  '.js': ['.ts', '.tsx', '.jsx'],
  '.mjs': ['.mts'],
  '.cjs': ['.cts'],
}

function scriptImports(line: string) {
  const result: string[] = []
  const declarations =
    /^\s*(?:import(?:\s+type)?|export)\s+(?:[^"']+?\s+from\s*)?['"]([^'"]+)['"]/.exec(line)
  if (declarations?.[1]) result.push(declarations[1])
  for (const match of line.matchAll(/\b(?:require|import)\s*\(\s*['"]([^'"]+)['"]\s*\)/g))
    if (match[1]) result.push(match[1])

  return result
}

function pythonImports(line: string) {
  const result: string[] = []
  const from = /^\s*from\s+(\.*[A-Za-z_][\w.]*|\.+)\s+import\s+([^#]+)/.exec(line)
  const direct = /^\s*import\s+([^#]+)/.exec(line)
  if (from?.[1] && from[2]) {
    const named = from[2]
      .replace(/[()]/g, '')
      .split(',')
      .map((value) => value.trim().split(/\s+/)[0] ?? '')
    const prefix = from[1].endsWith('.') ? from[1] : `${from[1]}.`
    result.push(
      from[1],
      ...named.filter((value) => /^\w+$/.test(value)).map((value) => prefix + value),
    )
  }
  if (direct?.[1])
    result.push(...direct[1].split(',').map((value) => value.trim().split(/\s+/)[0] ?? ''))

  return result
}

function rubyImports(line: string) {
  const path = /^\s*require_relative\s*\(?\s*['"]([^'"]+)['"]/.exec(line)?.[1]
  if (!path) return []
  return [path.startsWith('.') ? path : './' + path]
}

function rustImports(line: string) {
  const result: string[] = []
  const module = /^\s*(?:pub(?:\(crate\))?\s+)?mod\s+(\w+)\s*;/.exec(line)
  const uses = /^\s*use\s+((?:crate|self|super)(?:::\w+)+)/.exec(line)
  if (module) result.push('self::' + module[1])
  if (uses?.[1]) result.push(uses[1])
  return result
}

/** Extract literal local import references without loading any external module. */
export function imports(line: string, ext: string) {
  if (/^\.(?:[cm]?[jt]sx?|vue|svelte)$/.test(ext)) return scriptImports(line)
  if (ext === '.py') return pythonImports(line)
  if (ext === '.rb') return rubyImports(line)
  if (ext === '.rs') return rustImports(line)
  return []
}

function pythonCandidates(reference: string, dir: string, root: string) {
  if (!/^\.*[A-Za-z_]?[\w.]*$/.test(reference)) return []
  const leading = /^\.+/.exec(reference)?.[0].length ?? 0
  const module = reference.slice(leading).replaceAll('.', '/')
  const bases = leading
    ? [path.posix.join(dir, ...Array<string>(leading - 1).fill('..'), module)]
    : [path.posix.join(root, module), path.posix.join(root, 'src', module)]
  return bases.flatMap((base) => [`${base}.py`, path.posix.join(base, '__init__.py')])
}

function rustCandidates(reference: string, dir: string, root: string) {
  const [first, ...parts] = reference.split('::')
  const base =
    first === 'crate'
      ? path.posix.join(root, 'src')
      : first === 'super'
        ? path.posix.dirname(dir)
        : dir
  return [parts, parts.slice(0, -1)].flatMap((parts) => {
    const module = path.posix.join(base, ...parts)
    return [`${module}.rs`, path.posix.join(module, 'mod.rs')]
  })
}

/** Resolve possible local files for a language-specific import reference. */
export function importCandidates(reference: string, source: string, repository: string) {
  const ext = path.posix.extname(source).toLowerCase()
  const dir = path.posix.dirname(source)
  const root = repository === '.' ? '' : repository

  if (ext === '.py') return pythonCandidates(reference, dir, root)
  if (ext === '.rs') return rustCandidates(reference, dir, root)
  if (!/^\.{1,2}\//.test(reference)) return []
  const base = path.posix.join(dir, reference)
  if (ext === '.rb') return [base, `${base}.rb`]
  const extensions = [
    '.js',
    '.mjs',
    '.cjs',
    '.ts',
    '.mts',
    '.cts',
    '.jsx',
    '.tsx',
    '.vue',
    '.svelte',
    '.json',
  ]
  if (path.posix.extname(base)) {
    const translated = translatedExtensions[path.posix.extname(base)] ?? []
    return [base, ...translated.map((ext) => base.replace(/\.[^.]+$/, ext))]
  }
  return [base, ...extensions.flatMap((ext) => [`${base}${ext}`, `${base}/index${ext}`])]
}
