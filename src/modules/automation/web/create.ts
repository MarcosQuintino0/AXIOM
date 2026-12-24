import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import { isRecord, requireThat as check } from '../../../core/shared/assertions.js'
import { templateFiles, templateRoot } from './files.js'

const DATABASE = 'src/suporte/banco.ts'
const DATABASE_PACKAGES = { '@types/pg': '8.23.1', pg: '8.23.1' }

function named(path: string, text: string, name: string, database: boolean) {
  if (path === 'plano.json') return text.replace('"suite-web"', JSON.stringify(name))
  if (path !== 'package.json') return text
  const manifest: unknown = JSON.parse(text)
  check(isRecord(manifest) && isRecord(manifest.devDependencies), 'Invalid suite model manifest')
  manifest.name = name
  if (database) Object.assign(manifest.devDependencies, DATABASE_PACKAGES)
  return JSON.stringify(manifest, null, 2) + '\n'
}

/** Copy the suite model into a folder. Nothing existing is ever overwritten. */
export function createSuite(directory: string, name: string, options: { database?: boolean } = {}) {
  check(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name), 'Use a kebab-case name for the suite')
  const database = options.database === true
  const files = templateFiles().map(({ path, text }) => ({
    path,
    text: named(path, text(), name, database),
  }))
  if (database)
    files.push({
      path: DATABASE,
      text: readFileSync(join(templateRoot('modelos'), 'banco-postgres.ts.modelo'), 'utf8'),
    })
  const root = resolve(directory)
  const occupied = files.filter(({ path }) => existsSync(join(root, path))).map(({ path }) => path)
  check(!occupied.length, 'The folder already has suite files: ' + occupied.slice(0, 5).join(', '))
  for (const { path, text } of files) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text, { flag: 'wx' })
  }
  return { suite: root, arquivos: files.length, proximo: 'npm install; preencha docs/sistema.md' }
}
