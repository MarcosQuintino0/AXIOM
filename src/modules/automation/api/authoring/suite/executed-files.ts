import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

import type { FullConfig, Reporter, Suite } from 'playwright/types/testReporter'
import ts from 'typescript'

/** Only static imports can describe a fixed file set. Type-only imports have no runtime effect. */
function references(file: string, source: string) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest)
  const names: string[] = []
  let complete = true
  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) {
      if (ts.isStringLiteral(node.moduleSpecifier)) names.push(node.moduleSpecifier.text)
      else complete = false
    }
    if (
      ts.isExportDeclaration(node) &&
      !node.isTypeOnly &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    )
      names.push(node.moduleSpecifier.text)
    if (ts.isImportEqualsDeclaration(node)) complete = false
    if (ts.isCallExpression(node) && isModuleCall(node)) complete = false
    ts.forEachChild(node, visit)
  }
  visit(tree)
  return { names, complete }
}

function isModuleCall({ expression }: ts.CallExpression) {
  return (
    expression.kind === ts.SyntaxKind.ImportKeyword ||
    (ts.isIdentifier(expression) && expression.text === 'require')
  )
}

function isFile(path: string) {
  return existsSync(path) && statSync(path).isFile()
}

function localTarget(from: string, specifier: string) {
  const base = resolve(dirname(from), specifier)
  const candidates = [base, base.replace(/\.js$/u, '.ts'), base + '.ts', base + '.js']
  candidates.push(base + '.json', join(base, 'index.ts'), join(base, 'index.js'))
  return candidates.find(isFile)
}

function installed(from: string, specifier: string) {
  if (isBuiltin(specifier)) return true
  const parts = specifier.split('/')
  const name = parts.slice(0, specifier.startsWith('@') ? 2 : 1).join('/')
  for (let folder = dirname(from); ; folder = dirname(folder)) {
    if (existsSync(join(folder, 'node_modules', name, 'package.json'))) return true
    if (dirname(folder) === folder) return false
  }
}

function imports(file: string, source: string) {
  const local: string[] = []
  const scanned = references(file, source)
  let complete = scanned.complete
  for (const specifier of scanned.names) {
    if (!specifier.startsWith('.')) {
      complete &&= installed(file, specifier)
      continue
    }
    const target = localTarget(file, specifier)
    if (target) local.push(target)
    else complete = false
  }
  return { local, complete }
}

/** Read a regular file of the suite that is not reached through a link. */
function readInside(root: string, file: string) {
  const path = relative(root, file)
  if (!path || path === '..' || path.startsWith('..' + sep) || isAbsolute(path)) return undefined
  if (!isFile(file) || relative(join(root, path), realpathSync(file))) return undefined
  const bytes = readFileSync(file)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  return { path: path.split(sep).join('/'), sha256, source: bytes.toString('utf8') }
}

/** Follow the static imports of the entries. Anything that cannot be resolved leaves a gap. */
export function loadedFiles(root: string, entries: readonly string[]) {
  const files = new Map<string, string>()
  const seen = new Set<string>()
  const pending = [...entries]
  let complete = entries.length > 0
  for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
    if (seen.has(file)) continue
    seen.add(file)
    const read = readInside(root, file)
    if (!read) {
      complete = false
      continue
    }
    files.set(read.path, read.sha256)
    if (file.endsWith('.json')) continue
    const found = imports(file, read.source)
    complete &&= found.complete
    pending.push(...found.local)
  }
  const sorted = [...files].sort(([left], [right]) => (left < right ? -1 : 1))
  return { complete, files: sorted.map(([path, sha256]) => ({ path, sha256 })) }
}

function required(value: string | undefined, name: string) {
  if (!value || value !== value.trim() || value.length > 500 || /[\r\n\t]/u.test(value))
    throw new Error('Missing or invalid executed files ' + name)
  return value
}

function outputFile(root: string, path: string) {
  const file = resolve(root, path)
  const parent = dirname(file)
  const fromRoot = relative(root, file)
  if (isAbsolute(path) || !fromRoot || fromRoot.startsWith('..') || isAbsolute(fromRoot))
    throw new Error('Executed files report requires a path relative to the suite')
  if (!lstatSync(parent).isDirectory() || relative(parent, realpathSync(parent)))
    throw new Error('Executed files report requires an existing directory without symbolic links')
  return file
}

/** Inventory the statically reachable suite files before and after a run for comparison with the review. */
export default class ExecutedFilesReporter implements Reporter {
  readonly #output = process.env.QA_EXECUTED_FILES_REPORT
  readonly #identity:
    { project: string; testRevision: string; delivery: string; run: string } | undefined
  readonly #root = realpathSync(process.cwd())
  #entries: string[] = []
  #start: ReturnType<typeof loadedFiles> | undefined
  #failed = false

  constructor(options: { project: string }) {
    this.#identity = this.#output
      ? {
          project: required(options.project, 'project'),
          testRevision: required(process.env.QA_TEST_REVISION, 'test revision'),
          delivery: required(process.env.QA_DELIVERY, 'delivery'),
          run: required(process.env.QA_RUN, 'run'),
        }
      : undefined
  }

  onBegin(config: FullConfig, suite: Suite) {
    if (!this.#identity) return
    const declared = [config.configFile, config.globalSetup, config.globalTeardown]
    const specs = suite.allTests().map((item) => item.location.file)
    this.#entries = [...declared, ...specs].filter((item) => typeof item === 'string')
    this.#start = loadedFiles(this.#root, this.#entries)
  }

  onError() {
    this.#failed = true
  }

  onEnd() {
    if (!this.#output || !this.#identity || !this.#start) return
    const end = loadedFiles(this.#root, this.#entries)
    const unchanged = JSON.stringify(end) === JSON.stringify(this.#start)
    const complete = this.#start.complete && unchanged && !this.#failed
    const report = { schema: 1, ...this.#identity, complete, files: this.#start.files }
    const body = JSON.stringify(report, null, 2) + '\n'
    writeFileSync(outputFile(this.#root, this.#output), body, { flag: 'wx' })
  }
}
