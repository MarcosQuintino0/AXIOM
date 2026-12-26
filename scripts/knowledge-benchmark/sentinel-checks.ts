import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { KnowledgeScope } from '../../src/context/knowledge/index.js'
import { applyPreview, preview, readCollection } from '../../src/context/knowledge/onboarding.js'
import { requireThat } from '../../src/core/shared/assertions.js'
import { taskContext } from '../../src/modules/knowledge/task.js'
import { compactContext } from '../knowledge-transport.js'
import { receive } from './receipt.js'
import type { SentinelCase, SentinelSource } from './sentinel-cases.js'

type Context = ReturnType<typeof taskContext>
type Hit = Context['hits'][number]

const catalog = 'catalog.json'
const home = { organization: 'sentinel', product: 'atlas', version: '8' }
const day = { asOf: '2026-12-25', blind: false }

function reference({ source, line }: { source: string; line: number }) {
  return `${source}:${line}`
}

/** Run one check in an empty temporary QA workspace and always remove it. */
export function inWorkspace<Result>(action: (root: string) => Result) {
  const root = mkdtempSync(join(tmpdir(), 'qa-sentinel-'))
  try {
    return action(root)
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  }
}

function place(source: SentinelSource, index: number) {
  const {
    organization = home.organization,
    version = home.version,
    lines,
    id,
    kind,
    validTo,
  } = source
  const path = `inputs/source-${index + 1}.txt`
  const entry = { id, kind, path, component: 'panel', revision: 'r1', ...(validTo && { validTo }) }
  return { identity: { organization, product: home.product, version }, lines, entry }
}

type Placed = ReturnType<typeof place>

function isLocal({ identity }: Placed) {
  return identity.organization === home.organization && identity.version === home.version
}

function identifiers(files: Placed[]) {
  return files.map(({ entry }) => entry.id)
}

/** Files of the same product version share one catalog entry and one import. */
function byProduct(files: Placed[]) {
  const products = new Map<string, { identity: Placed['identity']; files: Placed[] }>()
  for (const file of files) {
    const { identity } = file
    const key = JSON.stringify(identity)
    const product = products.get(key) ?? { identity, files: [] }
    product.files.push(file)
    products.set(key, product)
  }
  return [...products.values()]
}

/** Import one product version through the ordinary preview, and prove that every line was read. */
function store(root: string, identity: Placed['identity'], files: Placed[]) {
  const scope: KnowledgeScope = { ...identity, ...day, sources: identifiers(files) }
  const { token, items } = preview(root, scope, catalog)
  const authored = files.reduce((total, { lines }) => total + lines.length, 0)
  requireThat(token && items.length === authored, 'Incomplete sentinel source')
  applyPreview(root, scope, catalog, token)
}

/** Lines that the reader may see, taken from the authored files and never from the engine. */
function visibleLines(files: Placed[], granted: string[]) {
  const texts = new Map<string, string>()
  for (const file of files) {
    const { id: source, validTo = day.asOf } = file.entry
    if (!isLocal(file) || !granted.includes(source) || validTo < day.asOf) continue
    for (const [index, text] of file.lines.entries())
      texts.set(reference({ source, line: index + 1 }), text)
  }
  return texts
}

/** Store every file, including those of other scopes, and open only what the case grants. */
export function openCase(root: string, { sources, grant }: SentinelCase) {
  const files = sources.map(place)
  mkdirSync(join(root, 'inputs'))
  for (const { entry, lines } of files) writeFileSync(join(root, entry.path), lines.join('\n'))
  const groups = byProduct(files)
  const products = groups.map((group) => ({
    ...group.identity,
    name: 'Atlas',
    sources: group.files.map(({ entry }) => entry),
  }))
  writeFileSync(join(root, catalog), JSON.stringify({ products }))
  for (const group of groups) store(root, group.identity, group.files)
  const granted = grant ?? identifiers(files.filter(isLocal))
  const view = readCollection(root, { ...home, ...day, sources: granted }, catalog)
  return { view, texts: visibleLines(files, granted) }
}

type Opened = ReturnType<typeof openCase>

function citedBy(hits: Hit[]) {
  return hits.flatMap((hit) => (hit.continuation ? [hit, hit.continuation] : [hit]))
}

/** Compare each citation with its authored line and its stored digest. Repetition also fails. */
function faithful({ view, texts }: Opened, hits: Hit[]) {
  const cited = citedBy(hits)
  const originals = new Map(view.items.map((item) => [item.id, item]))
  const exact = cited.every((item) => {
    const original = originals.get(item.id)
    return (
      original !== undefined &&
      texts.get(reference(item)) === item.text &&
      reference(original) === reference(item) &&
      original.digest === item.digest &&
      original.kind === item.kind
    )
  })
  return exact && new Set(cited.map(reference)).size === cited.length
}

/** Only a rule or document can state an expectation. Code and tickets remain observations. */
function keepsRoles({ hits, citations }: Context) {
  const roles = new Map(citations.map(({ id, role }) => [id, role]))
  return (
    citations.length === hits.length &&
    roles.size === hits.length &&
    hits.every(({ id, kind, support, via }) => {
      if (support || (via && via.relation !== 'equivalent')) return roles.get(id) === 'related'
      const expected = kind === 'rule' || kind === 'document' ? 'reference' : 'observation'
      return roles.get(id) === expected
    })
  )
}

/** Tell whether one result meets every explicit expectation of its case. */
export function meets(entry: SentinelCase, opened: Opened, result: Context) {
  const { required, forbidden = [], action, declared = false, omits = false } = entry
  const { hits, omitted, usedChars, maxChars, context } = result
  const delivered = new Set(citedBy(hits).map(reference))
  const skipped = omitted.budget + omitted.limit
  const expectations = [
    faithful(opened, hits),
    required.length ? required.every((line) => delivered.has(line)) : delivered.size === 0,
    !forbidden.some((line) => delivered.has(line)),
    result.nextAction === action,
    keepsRoles(result),
    hits.some((hit) => hit.via?.relation === 'equivalent') === declared,
    omits ? skipped > 0 : skipped === 0,
    maxChars === (entry.options?.maxChars ?? 6000),
    hits.length <= (entry.options?.limit ?? 5),
    usedChars === context.length && usedChars <= maxChars,
  ]
  return expectations.every(Boolean)
}

/** Send the result through the compact transport. The independent receiver throws on any change. */
function deliver({ view }: Opened, result: Context, query: string | undefined) {
  const { groups } = receive(JSON.stringify(compactContext(result)), result.context, view, query)
  return groups.length === result.hits.length
}

/** Run every wording of one case against a fresh local collection. */
export function passesRetrieval(entry: SentinelCase) {
  return inWorkspace((root) => {
    const opened = openCase(root, entry)
    if (opened.view.items.length !== opened.texts.size) return false
    return entry.queries.every((text) => {
      const result = taskContext(opened.view, 'investigate', { ...entry.options, text })
      const query = entry.options?.terminology ? text : undefined
      return meets(entry, opened, result) && deliver(opened, result, query)
    })
  })
}
