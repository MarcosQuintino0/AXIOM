/** Refresh the versioned durations from downloaded manifests. */
import { globSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

import { requireThat as check } from '../../src/core/shared/assertions.js'
import { type Manifest, manifestsIn } from './verify.js'

type Times = Partial<Record<Manifest['platform'], Record<string, number>>>

/** Latest durations win. Entries of files that no longer exist are dropped. */
export function refresh(manifests: Manifest[], tests: string[], previous: Times) {
  check(manifests.length, 'Nenhum manifest-*.json encontrado')
  const existing = new Set(tests)
  const times: Times = {}
  for (const platform of ['linux', 'windows'] as const) {
    const measured = manifests
      .filter((part) => part.platform === platform)
      .flatMap((part) => part.files)
      .map((row) => [row.file, row.ms] as const)
    const merged = { ...previous[platform], ...Object.fromEntries(measured) }
    const rows = Object.entries(merged).filter(([file]) => existing.has(file))
    if (rows.length) times[platform] = Object.fromEntries(rows.sort())
  }
  return times
}

function read(file: string, fallback: unknown): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const folder = process.argv[2]
  check(folder, 'Uso: npm run ci:tempos -- PASTA_DOS_MANIFESTOS')
  const tests = globSync('tests/**/*.test.ts').map((file) => file.replaceAll('\\', '/'))
  // type rationale: versioned file written by this command.
  const previous = read('quality/test-times.json', {}) as Times
  const next = refresh(manifestsIn(folder), tests, previous)
  writeFileSync('quality/test-times.json', JSON.stringify(next, null, 2) + '\n')
  console.log('Tempos atualizados.')
}
