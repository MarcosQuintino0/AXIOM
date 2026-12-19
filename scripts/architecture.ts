import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, posix, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import ts from 'typescript'

import { type SourceFacts, sourceFacts } from './engineering/facts.js'
import { checkPolicy, layerRules } from './engineering/policy.js'

const declared = layerRules()
const LAYERS = new Map(declared.map((rule) => [rule.name, rule.allows]))
const LEGACY_STORE = 'core/store.ts'
const CORE_TYPES = 'core/types.ts'

// Repository folders that hold measurement, tests or gates; the shipped runtime never imports them.
const EVALUATION = /^\.\.\/(?:scripts|tests|evals|evaluation)(?:\/|$)/

type ReferenceKind = 'runtime' | 'type' | 'augmentation'
/** Findings reported for module-owned capability declarations and their generated index. */
export type CapabilityCode =
  'invalid' | 'duplicate' | 'reference' | 'cycle' | 'boundary' | 'undeclared' | 'index'
type IssueCode =
  | `capability-${CapabilityCode}`
  | 'evaluation'
  | 'unclassified'
  | 'internal'
  | 'boundary'
  | 'legacy-store'
  | 'core-augmentation'
  | 'missing-source'
  | 'cycle'
  | 'decision'
  | 'product-core'

interface SyntaxReference {
  specifier: ts.Node | undefined
  kind: ReferenceKind
}

export interface Dependency {
  target: string
  kind: ReferenceKind
  line: number
}

export interface ArchitectureIssue {
  code: IssueCode
  file: string
  line: number
  message: string
}

// With verbatimModuleSyntax, inline type specifiers leave an empty runtime import or export.
function declarationKind(isTypeOnly: boolean | undefined): ReferenceKind {
  return isTypeOnly ? 'type' : 'runtime'
}

function moduleReference(node: ts.Node): SyntaxReference | undefined {
  if (ts.isImportDeclaration(node)) {
    return { specifier: node.moduleSpecifier, kind: declarationKind(node.importClause?.isTypeOnly) }
  }
  if (ts.isExportDeclaration(node)) {
    return { specifier: node.moduleSpecifier, kind: declarationKind(node.isTypeOnly) }
  }
  if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
    return {
      specifier: node.moduleReference.expression,
      kind: declarationKind(node.isTypeOnly),
    }
  }
  if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
    return { specifier: node.arguments[0], kind: 'runtime' }
  }
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
    return { specifier: node.argument.literal, kind: 'type' }
  }
  if (ts.isModuleDeclaration(node) && ts.isStringLiteral(node.name)) {
    return { specifier: node.name, kind: 'augmentation' }
  }
  return undefined
}

function staticSpecifier(node: ts.Node): string | undefined {
  if (ts.isStringLiteralLike(node)) return node.text
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) {
    return staticSpecifier(node.expression)
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = staticSpecifier(node.left)
    const right = staticSpecifier(node.right)
    if (left !== undefined && right !== undefined) return left + right
  }
  return undefined
}

function localTarget(file: string, specifier: string): string | undefined {
  if (!specifier.startsWith('./') && !specifier.startsWith('../')) return undefined

  const [path] = specifier.split(/[?#]/, 1)
  if (!path) return undefined

  const target = posix.normalize(posix.join(posix.dirname(file), path))
  const outside = target === '..' || target.startsWith('../')
  if (outside && !EVALUATION.test(target)) return undefined
  return target.replace(/\.js$/, '.ts')
}

/** Resolve local edges without evaluating the source, including files read from Git. */
export function dependencies(source: ts.SourceFile): Dependency[] {
  const file = source.fileName
  const references: Dependency[] = []

  function inspect(node: ts.Node): void {
    const reference = moduleReference(node)
    if (reference?.specifier) {
      const specifier = staticSpecifier(reference.specifier)
      const target = specifier && localTarget(file, specifier)
      if (target) {
        const { line } = source.getLineAndCharacterOfPosition(reference.specifier.getStart(source))
        references.push({ target, kind: reference.kind, line: line + 1 })
      }
    }
    ts.forEachChild(node, inspect)
  }

  inspect(source)
  return references
}

/** Classify a source path for both the dependency gate and the map. */
export function layer(file: string): string {
  if (file === 'cli.ts' || file === 'cli.mjs') return 'cli'
  return file.split('/')[0] ?? ''
}

function breaksBoundary(file: string, target: string): boolean {
  const origin = layer(file)
  const destination = layer(target)
  return !LAYERS.get(origin)?.includes(destination)
}

function outsideOwner(file: string, target: string): boolean {
  const boundary = target.lastIndexOf('/internal/')
  if (boundary < 0) return false
  const owner = target.slice(0, boundary)
  return !file.startsWith(owner + '/') && file !== owner + '.ts'
}

function isSourceFile(file: string): boolean {
  return file.endsWith('.ts') || file.endsWith('.mjs')
}

function dependencyIssue(
  file: string,
  { target, kind, line }: Dependency,
  sources: ReadonlyMap<string, Dependency[]>,
): ArchitectureIssue | undefined {
  if (EVALUATION.test(target)) {
    return { code: 'evaluation', file, line, message: 'Runtime cannot import ' + target }
  }
  if (kind === 'augmentation' && target === CORE_TYPES) {
    return { code: 'core-augmentation', file, line, message: 'Declare core types in ' + CORE_TYPES }
  }
  if (kind === 'runtime' && target === LEGACY_STORE && file !== LEGACY_STORE) {
    return {
      code: 'legacy-store',
      file,
      line,
      message: 'Import a specific module instead of ' + LEGACY_STORE,
    }
  }
  if (breaksBoundary(file, target)) {
    return { code: 'boundary', file, line, message: layer(file) + ' cannot depend on ' + target }
  }
  if (outsideOwner(file, target)) {
    return {
      code: 'internal',
      file,
      line,
      message: 'Use the public entry point instead of ' + target,
    }
  }
  if (isSourceFile(target) && !sources.has(target)) {
    return {
      code: 'missing-source',
      file,
      line,
      message: 'Local source file does not exist: ' + target,
    }
  }
  return undefined
}

function runtimeCycles(sources: ReadonlyMap<string, Dependency[]>): ArchitectureIssue[] {
  const finished = new Set<string>()
  const active = new Map<string, number>()
  const path: string[] = []
  const issues: ArchitectureIssue[] = []

  function visit(file: string): void {
    if (finished.has(file)) return

    active.set(file, path.length)
    path.push(file)
    for (const { target, line, kind } of sources.get(file) ?? []) {
      if (kind !== 'runtime' || !sources.has(target)) continue

      const cycleStart = active.get(target)
      if (cycleStart === undefined) {
        visit(target)
        continue
      }

      const cycle = [...path.slice(cycleStart), target]
      issues.push({
        code: 'cycle',
        file,
        line,
        message: 'Runtime dependency cycle: ' + cycle.join(' -> '),
      })
    }
    path.pop()
    active.delete(file)
    finished.add(file)
  }

  for (const file of sources.keys()) visit(file)
  return issues
}

export interface SourceGraph {
  facts: ReadonlyMap<string, SourceFacts>
  sources: ReadonlyMap<string, Dependency[]>
  issues: ArchitectureIssue[]
}

/** Resolve dependencies and record gate findings from the same syntax tree traversal. */
export function inspectArchitecture(sourceRoot: string): SourceGraph {
  const files = readdirSync(sourceRoot, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && isSourceFile(entry.name))
    .map((entry) => relative(sourceRoot, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort()
  const sources = new Map<string, Dependency[]>()
  const facts = new Map<string, SourceFacts>()
  for (const file of files) {
    const source = ts.createSourceFile(
      file,
      readFileSync(join(sourceRoot, file), 'utf8'),
      ts.ScriptTarget.Latest,
    )
    sources.set(file, dependencies(source))
    facts.set(file, sourceFacts(source, layer(file) === 'cli'))
  }
  const issues: ArchitectureIssue[] = []
  for (const [file, references] of sources) {
    if (/^core\/(?:.*\/)?products?\//.test(file)) {
      issues.push({
        code: 'product-core',
        file,
        line: 1,
        message: 'Product-specific adapters cannot live under core.',
      })
    }
    if (!LAYERS.has(layer(file))) {
      issues.push({
        code: 'unclassified',
        file,
        line: 1,
        message: 'Define a dependency policy for ' + layer(file),
      })
    }
    for (const reference of references) {
      const issue = dependencyIssue(file, reference, sources)
      if (issue) issues.push(issue)
    }
  }
  return { sources, facts, issues: [...issues, ...runtimeCycles(sources)] }
}

/** Check layer boundaries, compatibility boundaries and runtime cycles for statically resolved source imports. */
export function checkArchitecture(sourceRoot: string): ArchitectureIssue[] {
  const { issues } = inspectArchitecture(sourceRoot)
  // Synthetic fixture roots exercise imports without looking up the enclosing PR history.
  const projectSource = fileURLToPath(new URL('../src', import.meta.url))
  if (resolve(sourceRoot) !== resolve(projectSource)) return issues
  const review = checkPolicy(dirname(resolve(sourceRoot)), process.env.QA_BASE_SHA, declared)
  return [...issues, ...review.issues]
}
