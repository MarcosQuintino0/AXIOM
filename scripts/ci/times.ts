/** Refresh the versioned durations and the document readers from downloaded manifests. */
import { globSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

import { requireThat as check } from '../../src/core/shared/assertions.js'
import { type Manifest, manifestsIn } from './verify.js'

type Times = Partial<Record<Manifest['platform'], Record<string, number>>>

/** Latest durations win. Entries of files that no longer exist are dropped. */
export function refresh(
  manifests: Manifest[],
  tests: string[],
  previous: { times: Times; text: string[] },
) {
  check(manifests.length, 'Nenhum manifest-*.json encontrado')
  const existing = new Set(tests)
  const times: Times = {}
  for (const platform of ['linux', 'windows'] as const) {
    const measured = manifests
      .filter((part) => part.platform === platform)
      .flatMap((part) => part.files)
      .map((row) => [row.file, row.ms] as const)
    const merged = { ...previous.times[platform], ...Object.fromEntries(measured) }
    const rows = Object.entries(merged).filter(([file]) => existing.has(file))
    if (rows.length) times[platform] = Object.fromEntries(rows.sort())
  }
  const traced = manifests.filter((part) => part.platform === 'linux').flatMap((part) => part.files)
  const ran = new Set(traced.map((row) => row.file))
  // A file that ran and no longer reads documents leaves the list. Others are kept.
  const kept = previous.text.filter((file) => existing.has(file) && !ran.has(file))
  const readers = traced.filter((row) => row.text && existing.has(row.file)).map((row) => row.file)
  return { times, text: [...new Set([...kept, ...readers])].sort() }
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
  const next = refresh(manifestsIn(folder), tests, {
    // type rationale: versioned files written by this command.
    times: read('quality/test-times.json', {}) as Times,
    // type rationale: versioned files written by this command.
    text: read('quality/text-tests.json', []) as string[],
  })
  writeFileSync('quality/test-times.json', JSON.stringify(next.times, null, 2) + '\n')
  writeFileSync('quality/text-tests.json', JSON.stringify(next.text, null, 2) + '\n')
  console.log('Tempos e ' + next.text.length + ' testes de documentos atualizados.')
}
