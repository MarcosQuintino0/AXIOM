import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import { isRecord, requireThat as check } from '../../../core/shared/assertions.js'
import { PLAN_FILE, templateFiles, templateRoot } from './files.js'

const DATABASE = 'tools/banco.ts'
const LOCAL_ADDRESS =
  /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]|[a-z0-9-]+\.localhost)(?::\d+)?$/
const DATABASE_PACKAGES = { '@types/pg': '8.23.1', pg: '8.23.1' }

interface Options {
  database?: boolean
  /** Local address used when QA_BASE_URL is not set. */
  address?: string
}

function named(path: string, text: string, name: string, { database, address }: Options) {
  if (path === 'tools/ambiente.ts' && address)
    return text.replace("ENDERECO_PADRAO = ''", `ENDERECO_PADRAO = '${address}'`)
  if (path === PLAN_FILE) return text.replace('"suite-web"', JSON.stringify(name))
  if (path !== 'package.json') return text
  const manifest: unknown = JSON.parse(text)
  check(isRecord(manifest) && isRecord(manifest.devDependencies), 'Invalid suite model manifest')
  manifest.name = name
  if (database) Object.assign(manifest.devDependencies, DATABASE_PACKAGES)
  return JSON.stringify(manifest, null, 2) + '\n'
}

/** Copy the suite model into an empty folder: a wrong path must not write inside a product. */
export function createSuite(directory: string, name: string, options: Options = {}) {
  check(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name), 'Use a kebab-case name for the suite')
  const { address, database } = options
  check(
    !address || LOCAL_ADDRESS.test(address),
    '--endereco must be a local address without a path, such as http://127.0.0.1:3000: ' + address,
  )
  const files = templateFiles().map(({ path, text }) => ({
    path,
    text: named(path, text(), name, options),
  }))
  if (database)
    files.push({
      path: DATABASE,
      text: readFileSync(join(templateRoot('modelos'), 'banco-postgres.ts.modelo'), 'utf8'),
    })
  const root = resolve(directory)
  const occupied = existsSync(root) ? readdirSync(root).filter((name) => name !== '.git') : []
  check(!occupied.length, 'The folder is not empty: ' + occupied.slice(0, 5).join(', '))
  for (const { path, text } of files) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text, { flag: 'wx' })
  }
  return { suite: root, arquivos: files.length, proximo: 'npm install; preencha docs/sistema.md' }
}
