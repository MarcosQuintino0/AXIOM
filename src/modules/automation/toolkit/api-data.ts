import { readFileSync } from 'node:fs'

function dataPath(name: string) {
  return 'tools/core/api-data-' + name
}

// Earlier releases ended the schema at the event index. Keep those manifests reproducible.
function legacyJournal(text: string) {
  const start = text.indexOf('  -- Canonical attempts identify')
  const end = text.indexOf('  END;\n', start)
  if (start < 0 || end < 0) throw new Error('Cannot reconstruct the legacy API data journal')
  return text.slice(0, start) + text.slice(end + '  END;\n'.length)
}

export const DATA_INDEX = dataPath('index.ts')

/** Keep the distributed suite independent from the CLI and the QA Intelligence source tree. */
export function dataSources(legacy = false) {
  const source = new URL('../api/data/', import.meta.url)
  const names = [
    'attempt',
    'cleanup',
    'index',
    'journal',
    'resources',
    'snapshot',
    'types',
    'validation',
  ]
  const entries = names.map((module) => {
    const name = module + '.ts'
    const text = readFileSync(new URL(name, source), 'utf8').replaceAll('\r\n', '\n')
    const suite = text.replace(/from '\.\/([a-z0-9-]+)\.js'/gu, "from './api-data-$1.ts'")
    return [dataPath(name), legacy && module === 'journal' ? legacyJournal(suite) : suite] as const
  })
  return Object.fromEntries<string>(entries)
}
