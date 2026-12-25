/** Maps published scripts back to source files with the source maps, when the screen has them. */

export interface TreeNode {
  name: string
  resourceBytes: number
  unusedBytes?: number
  children?: TreeNode[]
}

export interface SourceMapArtifact {
  scriptUrl: string
  map?: { sources?: string[]; sourcesContent?: (string | null)[] | undefined } | undefined
}

/** One source file (or library) inside a published script. */
export interface SourcePart {
  /** Library name, or the source path of the product. */
  name: string
  library: boolean
  bytes: number
  unused: number
}

/** Source path without bundler prefixes and leading dots. */
export function cleanSource(path: string): string {
  return path
    .replaceAll('\\', '/')
    .replace(/^[a-z]+:\/\/\/?[^/]*?\/(?=\.|src|node_modules)/i, '')
    .replace(/^(\.\.?\/|\/)+/, '')
}

/** Package name of a source inside node_modules, or null for a file of the product. */
export function libraryOf(path: string): string | null {
  const after = cleanSource(path).split('node_modules/').at(-1)!
  if (after === cleanSource(path)) return null
  const [first = '', second = ''] = after.split('/')
  return first.startsWith('@') ? `${first}/${second}` : first
}

function leaves(node: TreeNode, prefix: string): TreeNode[] {
  const name = prefix ? `${prefix}/${node.name}` : node.name
  if (!node.children?.length) return [{ ...node, name }]
  return node.children.flatMap((child) => leaves(child, name))
}

/** Sources of one published script, biggest first. Empty when it has no source map. */
export function sourceParts(script: TreeNode): SourcePart[] {
  const parts = new Map<string, SourcePart>()
  for (const leaf of (script.children ?? []).flatMap((child) => leaves(child, ''))) {
    const library = libraryOf(leaf.name)
    const name = library ?? cleanSource(leaf.name)
    const part = parts.get(name) ?? { name, library: library !== null, bytes: 0, unused: 0 }
    part.bytes += leaf.resourceBytes
    part.unused += leaf.unusedBytes ?? 0
    parts.set(name, part)
  }
  return [...parts.values()].sort((a, b) => b.bytes - a.bytes)
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')

/** Product sources that import the library, read from the content kept in the source maps. */
export function importersOf(library: string, maps: readonly SourceMapArtifact[]): string[] {
  const pattern = new RegExp(
    `(?:\\bfrom\\s*|\\bimport\\s*\\(?\\s*|\\brequire\\(\\s*)['"]${escape(library)}(?:/[^'"]*)?['"]`,
  )
  const found = new Set<string>()
  for (const { map } of maps)
    map?.sources?.forEach((source, index) => {
      if (libraryOf(source) === null && pattern.test(map.sourcesContent?.[index] ?? ''))
        found.add(cleanSource(source))
    })
  return [...found]
}
