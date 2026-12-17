import { type Dirent, readdirSync } from 'node:fs'
import { join, posix } from 'node:path'

import { requireThat as check } from '../../../core/shared/assertions.js'
import { digest } from '../../../core/shared/hash.js'
import type { Finding } from '../standards/model.js'
import { safeEntry } from '../toolkit/files.js'
import { inputBytes } from './files.js'
import { blocker, type DocumentReference, filePath, type Plan } from './model.js'

const DOCUMENT_EXTENSION = /\.(?:md|mdx|txt|rst|adoc|pdf|docx?|odt|html?|json|ya?ml|csv)$/i
const ROOT_CONFIGURATION =
  /^(?:package(?:-lock)?\.json|tsconfig(?:\.[\w-]+)?\.json|(?:pnpm-lock|yarn)\.ya?ml)$/i
const INDEPENDENT_PATH =
  /^(?:src|tests|tools|test-results|playwright-report|qa-evidence|node_modules|cypress)(?:\/|$)/i
const SKIP_DIRECTORIES = new Set([
  'node_modules',
  'test-results',
  'playwright-report',
  'qa-evidence',
])

function documentaryFile(path: string) {
  return (
    path.toLowerCase() !== 'readme.md' &&
    !ROOT_CONFIGURATION.test(path) &&
    !path.split('/').some((part) => part.startsWith('.')) &&
    DOCUMENT_EXTENSION.test(path) &&
    !INDEPENDENT_PATH.test(path)
  )
}

/** A normative source is an independent Markdown file, with anchor validation handled separately. */
export function isRuleDocument(path: string) {
  return documentaryFile(path) && /\.md$/i.test(path)
}

function documentIssue(notes: Finding[], code: string, message: string, file: string) {
  blocker(notes, 'QA-19', { code, message }, { file })
}

function metadata(plan: Plan) {
  const otherRoles = new Set([
    ...plan.specs.map(({ path }) => path.toLowerCase()),
    ...plan.configs.map(({ path }) => path.toLowerCase()),
    ...plan.cases.map(({ spec }) => spec.toLowerCase()),
  ])
  const inherited = plan.cases.map(({ source }): DocumentReference => ({
    path: source.path,
    sha256: source.sha256,
    kind: 'rule',
  }))
  return { otherRoles, inherited }
}

function readDeclarations(plan: Plan, notes: Finding[]) {
  const { otherRoles, inherited } = metadata(plan)
  const valid = new Map<string, DocumentReference>()
  const explicit = new Set<string>()
  for (const document of plan.documents) {
    const key = document.path.toLowerCase()
    if (explicit.has(key)) {
      documentIssue(notes, 'duplicate-document', 'Declare each document once', document.path)
      continue
    }
    explicit.add(key)
    valid.set(key, document)
  }
  for (const rule of inherited) {
    const key = rule.path.toLowerCase()
    const declared = valid.get(key)
    if (declared && declared.kind !== 'rule') {
      documentIssue(
        notes,
        'incompatible-document-kind',
        'A case source must be inventoried as a rule',
        rule.path,
      )
    } else if (declared && (declared.path !== rule.path || declared.sha256 !== rule.sha256)) {
      documentIssue(
        notes,
        'conflicting-document-reference',
        'Case and inventory disagree on the document path or hash',
        rule.path,
      )
    }
    valid.set(key, rule)
  }
  return {
    documents: [...valid.values()],
    ruleSources: new Set(inherited.map(({ path }) => path)),
    otherRoles,
  }
}

function verifyDocument(project: string, document: DocumentReference, notes: Finding[]) {
  let bytes: Buffer
  try {
    bytes = inputBytes(project, document.path)
  } catch (error) {
    if (!(error instanceof Error)) throw error
    documentIssue(
      notes,
      'unreadable-document',
      'Unable to read the inventoried document',
      document.path,
    )
    return
  }
  if (digest(bytes) !== document.sha256) {
    documentIssue(
      notes,
      'document-hash-mismatch',
      'Document hash differs from the audit plan',
      document.path,
    )
  }
}

function scanFolder(project: string, directory: string) {
  if (directory !== '.') {
    check(filePath(directory) === directory, 'Expected a confined document directory')
    const entry = safeEntry(project, directory)
    if (!entry) return []
    check(entry.isDirectory(), 'Expected a document directory')
  }
  return readdirSync(join(project, directory), { withFileTypes: true }).sort((left, right) =>
    left.name.localeCompare(right.name),
  )
}

function pathOf(directory: string, name: string) {
  return directory === '.' ? name : directory + '/' + name
}

function childDirectory(directory: string, name: string) {
  return directory !== '.' && !name.startsWith('.') && !SKIP_DIRECTORIES.has(name.toLowerCase())
}

function visibleEntry(entry: Dirent, folder: string, notes: Finding[]) {
  const path = pathOf(folder, entry.name)
  const recursive = childDirectory(folder, entry.name)
  const documentary = documentaryFile(path)
  if (entry.isSymbolicLink() && (recursive || documentary)) {
    documentIssue(
      notes,
      'linked-document-entry',
      'Linked entry makes the document inventory incomplete',
      path,
    )
    return undefined
  }
  if (entry.isDirectory() && recursive) return { path, kind: 'directory' } as const
  if (entry.isFile() && documentary) return { path, kind: 'file' } as const
  return undefined
}

function readableFolder(project: string, folder: string, notes: Finding[]) {
  try {
    return scanFolder(project, folder)
  } catch (error) {
    if (!(error instanceof Error)) throw error
    documentIssue(
      notes,
      'incomplete-document-inventory',
      'Unable to inventory documents within the declared directory scope',
      folder,
    )
    return []
  }
}

function registerEntries(
  entries: Dirent[],
  folder: string,
  { queue, paths }: { queue: Set<string>; paths: Set<string> },
  notes: Finding[],
) {
  for (const entry of entries) {
    const visible = visibleEntry(entry, folder, notes)
    if (visible?.kind === 'directory') queue.add(visible.path)
    if (visible?.kind === 'file') paths.add(visible.path)
  }
}

function documentPaths(project: string, folders: Set<string>, notes: Finding[]) {
  const paths = new Set<string>()
  const queue = new Set([...folders].sort())
  let remaining = 5000
  for (const folder of queue) {
    const entries = readableFolder(project, folder, notes)
    remaining -= entries.length
    if (remaining < 0) {
      documentIssue(
        notes,
        'incomplete-document-inventory',
        'Document inventory exceeds the 5000 entry limit',
        folder,
      )
      break
    }
    registerEntries(entries, folder, { queue, paths }, notes)
  }
  return paths
}
function validDocument(document: DocumentReference, otherRoles: Set<string>, notes: Finding[]) {
  const path = document.path
  const locationValid = document.kind === 'rule' ? isRuleDocument(path) : documentaryFile(path)
  if (!locationValid || otherRoles.has(path.toLowerCase())) {
    documentIssue(
      notes,
      'incompatible-document-kind',
      'Document path conflicts with its declared role or type',
      path,
    )
  }
  return locationValid
}

function missingDocument(path: string, otherRoles: Set<string>, notes: Finding[]) {
  if (otherRoles.has(path.toLowerCase())) {
    documentIssue(
      notes,
      'incompatible-document-kind',
      'File in the documentation inventory is declared as a spec or configuration',
      path,
    )
  } else {
    documentIssue(
      notes,
      'missing-document',
      'Document in the inventoried directory is absent from the plan',
      path,
    )
  }
}

/** Check the bounded documentary inventory rooted in the plan's rule and supplement directories. */
export function auditDocuments(project: string, plan: Plan, notes: Finding[]) {
  const { documents, ruleSources, otherRoles } = readDeclarations(plan, notes)
  const identified = new Set<string>()
  const folders = new Set<string>()
  for (const document of documents) {
    if (!validDocument(document, otherRoles, notes)) continue
    identified.add(document.path)
    folders.add(posix.dirname(document.path))
    if (!ruleSources.has(document.path)) verifyDocument(project, document, notes)
  }
  for (const path of documentPaths(project, folders, notes)) {
    if (!identified.has(path)) missingDocument(path, otherRoles, notes)
  }
}
