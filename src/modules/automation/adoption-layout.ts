import { isRecord, requireThat as check } from '../../core/shared/assertions.js'
import type { Profile } from './project/input.js'
import type { SnapshotEntry } from './toolkit/files.js'

export const EXCLUDED_SOURCE_DIRECTORIES = new Set([
  '.git',
  'node_modules',
  'test-results',
  'playwright-report',
])

/** Validate an explicit spec directory shared by adoption, standards and audit. */
export function normalizedScope(path: string) {
  const segments = path.replaceAll('\\', '/').split('/')
  check(
    segments.every(
      (segment) =>
        /^[a-z\d_][\w.-]*$/i.test(segment) &&
        !EXCLUDED_SOURCE_DIRECTORIES.has(segment.toLowerCase()),
    ),
    'Use a spec root relative to the project without traversal or generated directories',
  )
  return segments.join('/')
}

/** Verify the optional adopted layout in an existing schema 1 project marker. */
export function readAdoption(value: unknown) {
  check(
    isRecord(value) && Object.keys(value).length === 1 && typeof value.specRoot === 'string',
    'Expected adoption with one relative specRoot',
  )
  return { specRoot: normalizedScope(value.specRoot) }
}

/** Locate Cypress specs in the native layout or the documented tests fallback. */
export function resolveAdoption(profile: Profile, entries: SnapshotEntry[]) {
  if (profile !== 'cypress') return { specRoot: 'tests' }
  const specs = entries.filter(
    ({ path, kind }) =>
      kind === 'file' &&
      /\.cy\.[cm]?[jt]sx?$/i.test(path) &&
      path.split('/').every((part) => !EXCLUDED_SOURCE_DIRECTORIES.has(part.toLowerCase())),
  )
  const primary = specs.some(({ path }) => path.startsWith('cypress/e2e/'))
  const fallback = specs.some(({ path }) => path.startsWith('tests/'))
  return { specRoot: !primary && fallback ? 'tests' : 'cypress/e2e' }
}
