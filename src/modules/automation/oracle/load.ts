import { readFile, stat } from 'node:fs/promises'

import { scopedPath } from '../../../context/safety.js'
import { requireThat as check } from '../../../core/shared/assertions.js'
import { readMapJson } from '../../product-map/files.js'
import { fields, list, oneOf, relativePath, text } from '../input-fields.js'
import { strictJson } from '../json.js'
import type { DeclaredCase, inventoryCases } from '../standards/inventory.js'
import { type Assertion, parseAuthority, parseManifest, type Rule } from './documents.js'
import { canonical, exactNumbers, sha256 } from './values.js'

const MAX_FILE_BYTES = 4 * 1024 * 1024

/** Read one request with the paths of each role's file, all relative to the QA root. */
async function readRequest(root: string, path: string) {
  const value = await readMapJson(root, path, strictJson)
  const required = ['schema', 'project', 'manifest', 'authority', 'reviews']
  const optional = ['baseline', 'profile', 'specRoot', 'captures', 'executedFiles']
  const raw = fields(value, 'request', required, optional)
  check(raw.schema === 1, 'Expected oracle request schema 1')
  const profile =
    raw.profile === undefined
      ? undefined
      : oneOf(raw.profile, 'profile', ['playwright', 'cypress', 'api'])
  return {
    project: text(raw.project, 'project', 500),
    manifest: relativePath(raw.manifest, 'manifest'),
    authority: relativePath(raw.authority, 'authority'),
    reviews: relativePath(raw.reviews, 'reviews'),
    baseline: raw.baseline === undefined ? undefined : relativePath(raw.baseline, 'baseline'),
    profile,
    specRoot: raw.specRoot === undefined ? undefined : relativePath(raw.specRoot, 'specRoot'),
    captures: evidencePaths(raw.captures, 'captures'),
    executedFiles: evidencePaths(raw.executedFiles, 'executedFiles'),
  }
}

/** Evidence produced after the review, named by the request and never covered by the seal. */
function evidencePaths(value: unknown, where: string) {
  if (value === undefined) return []
  const paths = list(value, where, 50).map((item) => relativePath(item, where + ' item'))
  check(paths.length > 0, where + ' must not be empty')
  check(new Set(paths).size === paths.length, 'Repeated ' + where + ' path')
  return paths
}

/** Parse a role file and keep the hash of the exact text that was read. */
export async function readHashed(root: string, path: string) {
  const content = await readMapJson(root, path, (text) => text)
  check(typeof content === 'string', 'Expected a JSON document')
  return { hash: sha256(content), value: strictJson(content, exactNumbers) }
}

/** Hash a regular file inside `base`, or report that it cannot be read. */
export async function fileHash(base: string, path: string) {
  try {
    const file = await scopedPath(base, path)
    const entry = await stat(file)
    if (!entry.isFile() || entry.size > MAX_FILE_BYTES) return undefined
    return sha256(await readFile(file))
  } catch {
    return undefined
  }
}

/** Parameterized cases bring their data file even when the author does not list it. */
function reviewedFiles(cases: DeclaredCase[], assertion: Assertion) {
  const data = cases
    .filter((item) => item.id === assertion.case && item.file === assertion.spec)
    .flatMap((item) => item.data?.file ?? [])
  return [...new Set([assertion.spec, ...assertion.files, ...data])].sort()
}

/** Digest that a reviewer approves: declared assertion, rule, expectation and file contents. */
async function assertionDigest(
  { selection: { project }, cases }: ReturnType<typeof inventoryCases>,
  assertion: Assertion,
  rules: Rule[],
  author: string,
) {
  const paths = reviewedFiles(cases, assertion)
  const files = await Promise.all(
    paths.map(async (path) => ({ path, sha256: await fileHash(project, path) })),
  )
  if (files.some((file) => !file.sha256)) return undefined
  const rule = rules.find(
    (item) => item.id === assertion.rule.id && item.revision === assertion.rule.revision,
  )
  const expectation = rule?.expectations.find((item) => item.id === assertion.expectation)
  return sha256(
    canonical({
      author,
      assertion: assertion.declared,
      rule: rule && {
        status: rule.status,
        criterion: rule.criterion,
        approvedBy: rule.approvedBy,
        source: rule.source,
        expectation: expectation?.declared,
      },
      files,
    }),
  )
}

/** Load the author and authority inputs, the static case inventory and every digest. */
export async function loadSubject(root: string, requestPath: string) {
  const request = await readRequest(root, requestPath)
  const manifest = parseManifest((await readHashed(root, request.manifest)).value)
  const authority = await readHashed(root, request.authority)
  const rules = parseAuthority(authority.value)
  const standards = await import('../standards/inventory.js')
  const inventory = standards.inventoryCases(root, {
    path: request.project,
    ...(request.profile && { profile: request.profile }),
    ...(request.specRoot && { specRoot: request.specRoot }),
  })
  const digests = new Map<string, string | undefined>()
  for (const item of manifest.assertions)
    digests.set(item.id, await assertionDigest(inventory, item, rules, manifest.author))
  return { request, manifest, rules, authorityHash: authority.hash, inventory, digests }
}

export type Subject = Awaited<ReturnType<typeof loadSubject>>
