import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../src/modules/performance/', import.meta.url))

/** Layers of the module that each layer must not import; `entry` is the root index.ts. */
const FORBIDDEN: Readonly<Record<string, readonly string[]>> = {
  shared: ['api', 'screen', 'joint', 'report', 'entry'],
  api: ['screen', 'joint', 'report', 'entry'],
  screen: ['api', 'joint', 'report', 'entry'],
  joint: ['report', 'entry'],
  report: ['entry'],
  entry: [],
}

/** Static imports, re-exports, dynamic imports and type imports all count. */
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*)['"`](\.[^'"`]+)['"`]/g

const layerOf = (path: string) => (path.includes('/') ? path.slice(0, path.indexOf('/')) : 'entry')

function violations(path: string, source: string): string[] {
  const layer = layerOf(path)
  return [...source.matchAll(SPECIFIER)].flatMap(([, specifier]) => {
    // Resolved from the module folder, so a path that leaves it and comes back is still seen.
    const full = posix.join('/modules/performance', posix.dirname(path), specifier!)
    if (!full.startsWith('/modules/performance/')) return []
    const target = full.slice('/modules/performance/'.length)
    return FORBIDDEN[layer]!.includes(layerOf(target)) ? [`${path} imports ${target}`] : []
  })
}

const files = readdirSync(root, { recursive: true, encoding: 'utf8' })
  .map((path) => path.replaceAll('\\', '/'))
  .filter((path) => path.endsWith('.ts'))

test('every performance source belongs to a known layer', () => {
  const unknown = files.filter((path) => !(layerOf(path) in FORBIDDEN))
  assert.deepEqual(unknown, [])
  assert.deepEqual(
    files.filter((path) => layerOf(path) === 'entry'),
    ['index.ts'],
  )
})

test('the two sides never import each other and shared imports no side', () => {
  const found = files.flatMap((path) => violations(path, readFileSync(join(root, path), 'utf8')))
  assert.deepEqual(found, [])
})

test('the layer rule catches every import form', () => {
  const source = [
    "import type { A } from '../api/a.js'",
    "export { b } from '../api/b.js'",
    "const c = await import('../api/c.js')",
    "import '../api/d.js'",
    'const e = await import(`../api/e.js`)',
    "import { f } from '../../performance/api/f.js'",
  ].join('\n')
  assert.equal(violations('screen/x.ts', source).length, 6)
  assert.equal(violations('report/x.ts', source).length, 0)
})
