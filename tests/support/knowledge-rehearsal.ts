import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import type { TestContext } from 'node:test'

import {
  ingestKnowledge,
  type KnowledgeItem,
  type KnowledgeScope,
  readKnowledge,
} from '../../src/context/knowledge/index.js'
import { present, record, stringValue } from './fixtures.js'

/** The grant that produced the backup revision in every synthetic workspace. */
export const grant: KnowledgeScope = {
  organization: 'north',
  product: 'sales',
  version: 'A',
  asOf: '2026-04-01',
  blind: false,
  sources: ['legacy', 'manual'],
}

/** The live grant stored in the current QA root unless a test narrows it. */
export const today: KnowledgeScope = { ...grant, asOf: '2026-04-02' }

/** Synthetic texts that must never leave the stores through a rehearsal. */
const privateTexts = [
  'Sales commission applies to closed orders',
  'Refunds require manager approval',
  'Refunds require two approvals',
  'Launch discount ends with the first day',
  'Legacy invoices round to whole cents',
  'Credit notes follow the legacy rounding',
  'Late fees apply after thirty days',
]

function rule(id: string, source: string, text: string, extra: Partial<KnowledgeItem> = {}) {
  const item: KnowledgeItem = {
    id,
    source,
    kind: 'rule',
    origin: 'rules.md',
    line: 1,
    version: 'A',
    text,
  }
  return { ...item, ...extra }
}

/** Backup material with a dependency chain from the legacy source and an expiring item. */
export function baseItems(version = 'A'): KnowledgeItem[] {
  const at = { version }
  return [
    rule('commission', 'manual', present(privateTexts[0]), at),
    rule('refund', 'manual', present(privateTexts[1]), at),
    rule('promo', 'manual', present(privateTexts[3]), { ...at, validTo: '2026-04-01' }),
    rule('old', 'legacy', present(privateTexts[4]), at),
    rule('derived', 'manual', present(privateTexts[5]), { ...at, derivedFrom: ['old'] }),
  ]
}

function updateItems(): KnowledgeItem[] {
  const manual = baseItems().filter((item) => item.source === 'manual')
  const changed = manual.map((item) =>
    item.id === 'refund' ? { ...item, text: present(privateTexts[2]) } : item,
  )
  return [...changed, rule('fee', 'manual', present(privateTexts[6]))]
}

/** Create a private temporary directory removed after the test. */
export function temporary(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-rehearsal-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

/** Locate a product database inside a QA root without computing its private name. */
export function storeIn(root: string, name: string) {
  return join(root, '.qa', 'knowledge', name)
}

/** Return the single product database name written below a synthetic QA root. */
export function onlyStore(root: string) {
  const names = readdirSync(join(root, '.qa', 'knowledge')).filter((name) =>
    name.endsWith('.sqlite'),
  )
  assert.equal(names.length, 1)
  return present(names[0])
}

/** Compute the lowercase SHA-256 a trusted manifest would record for a file. */
export function sha256(file: string) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

/** Write a JSON document below a QA root. */
export function saveJson(root: string, file: string, data: unknown) {
  writeFileSync(join(root, file), JSON.stringify(data))
}

/** Backup the first revision to a separate QA root, then advance the live store. */
export function rehearsalWorkspace(t: TestContext) {
  const live = temporary(t)
  const copy = temporary(t)
  ingestKnowledge(live, grant, { items: baseItems() })
  const name = onlyStore(live)
  const liveStore = storeIn(live, name)
  const copyStore = storeIn(copy, name)
  mkdirSync(dirname(copyStore), { recursive: true })
  copyFileSync(liveStore, copyStore)
  ingestKnowledge(live, today, { items: updateItems() })
  saveJson(live, 'scope.json', today)
  const request = (fields: Record<string, unknown> = {}) => ({
    authorized: true,
    blind: false,
    copyRoot: copy,
    sha256: sha256(copyStore),
    ...fields,
  })
  const ask = (fields: Record<string, unknown> = {}) =>
    saveJson(live, 'request.json', request(fields))
  ask()
  const digests = new Map(readKnowledge(live, today).items.map((item) => [item.id, item.digest]))
  const matches = (...ids: string[]) =>
    ids.sort().map((id) => ({ id, digest: present(digests.get(id)) }))
  const secrets = [...privateTexts, basename(live), basename(copy), 'legacy']
  return { live, copy, name, liveStore, copyStore, request, ask, matches, secrets }
}

/** Result of one public CLI invocation. */
export interface Outcome {
  status: number
  stdout: string
  stderr: string
}

/** Invoke the public rehearsal command exactly as an operator would. */
export function rehearse(root: string, ...args: string[]): Promise<Outcome> {
  const command = ['--import', 'tsx', 'scripts/knowledge.ts', 'rehearse', root, ...args]
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      command,
      { encoding: 'utf8', windowsHide: true },
      (error, stdout, stderr) => {
        const status = error ? (typeof error.code === 'number' ? error.code : 1) : 0
        resolve({ status, stdout, stderr })
      },
    )
  })
}

/** Snapshot every file name and byte digest in the product store directories. */
export function storeState(...roots: string[]) {
  return roots.map((root) => {
    const directory = join(root, '.qa', 'knowledge')
    if (!existsSync(directory)) return []
    return readdirSync(directory)
      .sort()
      .map((name) => {
        const path = join(directory, name)
        const { size, mtimeNs } = statSync(path, { bigint: true })
        return [name, sha256(path), size, mtimeNs]
      })
  })
}

/** The only fields a successful rehearsal may report. */
export interface Rehearsal {
  rehearsal: true
  copyRevision: number
  currentRevision: number
  matched: { id: string; digest: string }[]
  currentOnly: number
  copyOnly: number
}

function count(value: unknown) {
  assert.ok(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
  return value
}

/** Decode a successful rehearsal, rejecting any extra field such as approval or coverage. */
export function parseRehearsal(outcome: Outcome): Rehearsal {
  assert.equal(outcome.status, 0, outcome.stderr)
  const value: unknown = JSON.parse(outcome.stdout)
  const raw = record(value)
  const keys = ['copyOnly', 'copyRevision', 'currentOnly', 'currentRevision', 'matched']
  assert.deepEqual(Object.keys(raw).sort(), [...keys, 'rehearsal'])
  assert.equal(raw.rehearsal, true)
  assert.ok(Array.isArray(raw.matched))
  const entries: unknown[] = raw.matched
  const matched = entries.map((entry) => {
    const item = record(entry)
    assert.deepEqual(Object.keys(item).sort(), ['digest', 'id'])
    return { id: stringValue(item.id), digest: stringValue(item.digest) }
  })
  assert.deepEqual(
    matched.map(({ id }) => id),
    matched.map(({ id }) => id).sort(),
  )
  return {
    rehearsal: true,
    copyRevision: count(raw.copyRevision),
    currentRevision: count(raw.currentRevision),
    matched,
    currentOnly: count(raw.currentOnly),
    copyOnly: count(raw.copyOnly),
  }
}

/** Require a non-zero exit that reveals no output, text, location or source identity. */
export function assertSanitizedFailure(outcome: Outcome, secrets: string[], label: string) {
  assert.equal(outcome.status, 1, label)
  assert.match(outcome.stderr, /^Knowledge rehearsal failed$/m, label)
  assert.equal(outcome.stdout.trim(), '', label)
  for (const secret of secrets)
    assert.ok(!outcome.stderr.includes(secret), label + ' exposed a private detail')
}
