/** Shrink the raw V8 coverage of one part without joining it: only c8 joins, once, at the end. */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

interface ProcessCov {
  result: { url: string }[]
  'source-map-cache'?: Record<string, unknown>
}

function measured(root: string, url: string) {
  if (!url.startsWith('file:')) return false
  const local = relative(root, fileURLToPath(url)).replaceAll('\\', '/')
  return /^(?:src|scripts|dist)\//.test(local)
}

/**
 * Write one file per process with only the measured sources, and their source maps once per part.
 * Joining processes here and again in c8 would invent covered branches.
 */
export function compact(root: string, input: string, output: string, part: string) {
  const maps: Record<string, unknown> = {}
  mkdirSync(output, { recursive: true })
  for (const file of readdirSync(input).sort()) {
    // type rationale: raw coverage written by Node itself, read only for these two fields.
    const data = JSON.parse(readFileSync(join(input, file), 'utf8')) as ProcessCov
    for (const [url, map] of Object.entries(data['source-map-cache'] ?? {}))
      if (measured(root, url)) maps[url] = map
    const result = data.result.filter((script) => measured(root, script.url))
    if (result.length) writeFileSync(join(output, `${part}-${file}`), JSON.stringify({ result }))
  }
  const index = JSON.stringify({ result: [], 'source-map-cache': maps })
  writeFileSync(join(output, `${part}-maps.json`), index)
}
