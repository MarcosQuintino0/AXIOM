import { requireThat as check } from '../../../core/shared/assertions.js'
import { fields, list, oneOf, relativePath, text } from '../input-fields.js'

const ROLES = ['spec', 'helper', 'fixture', 'config', 'rule'] as const
const MATCHERS = ['equals', 'present', 'absent'] as const
const STAGES = ['request', 'api', 'persistence', 'ui'] as const

/** SHA-256 of one reviewed file. Rule files are relative to the QA root, others to the suite. */
export interface FilePin {
  path: string
  sha256: string
  role: (typeof ROLES)[number]
}

/** A comparison that every mandatory execution of the assertion's case must run. */
export interface ComparisonPin {
  assertion: string
  subject: ReturnType<typeof parseSubject>
  matcher: (typeof MATCHERS)[number]
}

export interface Pins {
  files?: FilePin[]
  comparisons?: ComparisonPin[]
  captures?: { path: string; sha256: string }[]
}

/** Parse one observed subject of a capture, as named by the reviewer. */
export function parseSubject(value: unknown) {
  const subject = fields(value, 'execution subject', ['stage', 'target', 'field'])
  return {
    stage: oneOf(subject.stage, 'subject stage', STAGES),
    target: text(subject.target, 'subject target', 500),
    field: text(subject.field, 'subject field', 500),
  }
}

/** Accept a lowercase SHA-256 of a file. */
export function fileDigest(value: unknown, where: string) {
  const hash = text(value, where, 64)
  check(/^[0-9a-f]{64}$/u.test(hash), where + ' must be 64 lowercase hex characters')
  return hash
}

/** Parse a non-empty list whose entries have distinct keys. */
export function distinct<T>(
  value: unknown,
  where: string,
  parse: (item: unknown) => T,
  key: (item: T) => string,
) {
  const items = list(value, where, 2000).map(parse)
  check(items.length > 0, where + ' must not be empty')
  check(new Set(items.map(key)).size === items.length, 'Repeated entry in ' + where)
  return items
}

function filePin(value: unknown): FilePin {
  const raw = fields(value, 'file pin', ['path', 'sha256', 'role'])
  return {
    path: relativePath(raw.path, 'file pin path'),
    sha256: fileDigest(raw.sha256, 'file pin sha256'),
    role: oneOf(raw.role, 'file pin role', ROLES),
  }
}

function comparisonPin(value: unknown): ComparisonPin {
  const raw = fields(value, 'comparison pin', ['assertion', 'subject', 'matcher'])
  return {
    assertion: text(raw.assertion, 'comparison pin assertion', 120),
    subject: parseSubject(raw.subject),
    matcher: oneOf(raw.matcher, 'comparison pin matcher', MATCHERS),
  }
}

function capturePin(value: unknown) {
  const raw = fields(value, 'capture pin', ['path', 'sha256'])
  return {
    path: relativePath(raw.path, 'capture pin path'),
    sha256: fileDigest(raw.sha256, 'capture pin sha256'),
  }
}

function comparisonKey({ assertion, subject }: ComparisonPin) {
  return JSON.stringify([assertion, subject.stage, subject.target, subject.field])
}

/** Parse the optional links that the reviewer fixes under the seal. */
export function parsePins(value: unknown): Pins | undefined {
  if (value === undefined) return undefined
  const raw = fields(value, 'pins', [], ['files', 'comparisons', 'captures'])
  check(Object.keys(raw).length > 0, 'pins must not be empty')
  const byPath = (item: { path: string }) => item.path
  return {
    ...(raw.files !== undefined && {
      files: distinct(raw.files, 'pinned files', filePin, byPath),
    }),
    ...(raw.comparisons !== undefined && {
      comparisons: distinct(raw.comparisons, 'pinned comparisons', comparisonPin, comparisonKey),
    }),
    ...(raw.captures !== undefined && {
      captures: distinct(raw.captures, 'pinned captures', capturePin, byPath),
    }),
  }
}
