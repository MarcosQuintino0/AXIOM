// Preloaded in every test process: records the test files that read repository documents.
// A change that only touches .md runs exactly those tests, so the list must stay complete.
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { relative, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'

const { QA_TRACE_ROOT: root, QA_TRACE_FILE: output } = process.env
const own = relative(root ?? '.', resolve(process.argv[1] ?? '.')).replaceAll('\\', '/')
if (/^tests\/.+\.test\.ts$/.test(own)) process.env.QA_TRACE_TEST = own

const folders = /^(?:docs|skills|engineering-skills|evals)(?:\/|$)/
let recorded = false

function inside(target) {
  if (typeof target !== 'string' && !(target instanceof URL)) return
  const path = target instanceof URL ? fileURLToPath(target) : target
  const local = relative(root, resolve(path)).replaceAll('\\', '/')
  if (!local.startsWith('..') && !local.includes('node_modules/')) return local
}

function watch(owner, name, matches) {
  const original = owner[name]
  owner[name] = function (target, ...rest) {
    const test = process.env.QA_TRACE_TEST
    const local = !recorded && test && inside(target)
    if (local !== undefined && local !== false && matches(local)) {
      recorded = true
      append(output, test + '\n')
    }
    return original.call(this, target, ...rest)
  }
}

const append = fs.appendFileSync
if (root && output) {
  const document = (path) => path.endsWith('.md')
  const listing = (path) => folders.test(path)
  for (const owner of [fs, fs.promises]) {
    for (const name of ['readFile', 'readFileSync', 'createReadStream', 'open', 'openSync'])
      if (owner[name]) watch(owner, name, document)
    for (const name of ['copyFile', 'copyFileSync', 'cp', 'cpSync'])
      if (owner[name]) watch(owner, name, (path) => document(path) || listing(path))
    for (const name of ['readdir', 'readdirSync', 'opendir', 'opendirSync'])
      if (owner[name]) watch(owner, name, listing)
  }
  syncBuiltinESMExports()
}
