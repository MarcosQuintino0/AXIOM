import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../src/modules/performance/', import.meta.url))

/** Layers of the module that each layer must not import; `entry` is the root index.ts. */
const FORBIDDEN: Readonly<Record<string, readonly string[]>> = {
  shared: ['api', 'screen', 'report', 'entry'],
  api: ['screen', 'report', 'entry'],
  screen: ['api', 'report', 'entry'],
  report: ['entry'],
  entry: [],
}

/** Static imports, re-exports, dynamic imports and type imports all count. */
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*)'(\.[^']+)'/g

const layerOf = (path: string) => (path.includes('/') ? path.slice(0, path.indexOf('/')) : 'entry')

function violations(path: string, source: string): string[] {
  const layer = layerOf(path)
  return [...source.matchAll(SPECIFIER)].flatMap(([, specifier]) => {
    const target = posix.normalize(posix.join(posix.dirname(path), specifier!))
    if (target.startsWith('..')) return []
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
  ].join('\n')
  assert.equal(violations('screen/x.ts', source).length, 4)
  assert.equal(violations('report/x.ts', source).length, 0)
})
