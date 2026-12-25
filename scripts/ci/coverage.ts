/** Shrink raw V8 coverage of one part to a single file that c8 can merge with the others. */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

interface ProcessCov {
  result: { scriptId: string; url: string; functions: unknown[] }[]
}

// The same merge that c8 applies, loaded from c8's own dependencies. It ships without types.
const fromC8 = createRequire(createRequire(import.meta.url).resolve('c8/package.json'))
// type rationale: only this one function of the library is used, with the shape Node writes.
const { mergeProcessCovs } = fromC8('@bcoe/v8-coverage') as {
  mergeProcessCovs: (covs: ProcessCov[]) => ProcessCov
}

function measured(root: string, url: string) {
  if (!url.startsWith('file:')) return false
  const local = relative(root, fileURLToPath(url)).replaceAll('\\', '/')
  return /^(?:src|scripts|dist)\//.test(local)
}

/** Merge every process file of a part, as c8 does, keeping source maps of measured files. */
export function compact(root: string, input: string, output: string, name: string) {
  let merged: ProcessCov = { result: [] }
  const maps: Record<string, unknown> = {}
  let pending: ProcessCov[] = []
  const flush = () => {
    merged = mergeProcessCovs([merged, ...pending])
    pending = []
  }
  for (const name of readdirSync(input).sort()) {
    // type rationale: raw coverage written by Node itself, read only for these two fields.
    const data = JSON.parse(readFileSync(join(input, name), 'utf8')) as ProcessCov & {
      'source-map-cache'?: Record<string, unknown>
    }
    for (const [url, map] of Object.entries(data['source-map-cache'] ?? {}))
      if (measured(root, url)) maps[url] = map
    pending.push({ result: data.result.filter((script) => measured(root, script.url)) })
    if (pending.length === 50) flush()
  }
  flush()
  mkdirSync(output, { recursive: true })
  writeFileSync(join(output, name), JSON.stringify({ ...merged, 'source-map-cache': maps }))
}
