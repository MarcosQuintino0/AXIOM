import { readFileSync } from 'node:fs'

function dataPath(name: string) {
  return 'tools/core/api-data-' + name
}

export const DATA_INDEX = dataPath('index.ts')

/** Keep the distributed suite independent from the CLI and the QA Intelligence source tree. */
export function dataSources() {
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
    return [dataPath(name), suite] as const
  })
  return Object.fromEntries<string>(entries)
}
