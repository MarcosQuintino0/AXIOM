import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import type { KnowledgeRecord, KnowledgeView } from '../../src/context/knowledge/index.js'
import { lineId } from '../../src/context/knowledge/merge.js'
import { applyPreview, preview, readCollection } from '../../src/context/knowledge/onboarding.js'
import { digest } from '../../src/core/shared/hash.js'
import { searchKnowledge } from '../../src/modules/knowledge/index.js'
import { taskContext } from '../../src/modules/knowledge/task.js'

function managed(line: number, text: string, extras: Partial<KnowledgeRecord> = {}) {
  const item = {
    id: lineId(extras.source ?? 'manual', line),
    source: 'manual',
    origin: 'inputs/manual.md · app@r1',
    kind: 'rule' as const,
    line,
    version: '2',
    text,
    stale: false,
    ...extras,
  }
  const result: KnowledgeRecord = { ...item, digest: digest(JSON.stringify(item)) }
  return result
}

function snapshot(...items: KnowledgeRecord[]): KnowledgeView {
  return {
    organization: 'aurora',
    product: 'gestao',
    version: '2',
    revision: 3,
    asOf: '2026-12-14',
    items,
    conflicts: [],
    gaps: [],
  }
}

const rule = managed(1, 'Cancelar venda devolve o estoque.')
const exception = managed(2, 'Exceto pedido faturado, que exige compensação.')
const query = { text: 'cancelar venda' }
const enabled = { ...query, continuation: true }

test('a matched rule carries the complete citation of its following exception', () => {
  const result = searchKnowledge(snapshot(exception, rule), enabled)
  assert.equal(result.hits.length, 1)
  const continuation = result.hits[0]?.continuation
  assert.equal(continuation?.relation, 'following-line')
  assert.equal(continuation?.id, exception.id)
  assert.equal(continuation?.source, exception.source)
  assert.equal(continuation?.origin, exception.origin)
  assert.equal(continuation?.line, 2)
  assert.equal(continuation?.digest, exception.digest)
  assert.equal(continuation?.text, exception.text)
  assert.equal(result.omitted.continuation, 0)
  assert.equal(result.usedChars, result.context.length)
  assert.deepEqual(JSON.parse(result.context).hits, JSON.parse(JSON.stringify(result.hits)))
})

test('each marker works for rules and documents, but only as a complete leading token', () => {
  const accepted = ['Exceto itens', 'SALVO, itens', 'A menos que haja itens', 'a  menos que: 2']
  const rejected = [
    'Excetos itens',
    'Salvo-conduto emitido',
    'Salvou itens',
    'A menos quente',
    'Itens, exceto faturados',
    'Exceto',
    'Salvo ...',
  ]
  for (const kind of ['rule', 'document'] as const) {
    const attached = (text: string) => {
      const anchor = managed(1, rule.text, { kind })
      return searchKnowledge(snapshot(anchor, managed(2, text, { kind })), enabled).hits[0]
        ?.continuation?.text
    }
    for (const text of accepted) assert.equal(attached(text), text)
    for (const text of rejected) assert.equal(attached(text), undefined, text)
  }
})

test('lines that differ in identity, validity or adjacency are never attached', () => {
  const variants: Partial<KnowledgeRecord>[] = [
    { stale: true },
    { version: '1' },
    { kind: 'document' },
    { origin: 'inputs/manual.md · app@r2' },
    { source: 'memo' },
    { source: 'memo', id: exception.id },
    { id: 'manual-exception' },
    { line: 3, id: lineId('manual', 3) },
    { line: 3 },
    { validTo: '2026-12-13' },
    { validFrom: '2026-12-15' },
    { claim: { key: 'fee', value: '10' } },
    { derivedFrom: [rule.id] },
  ]
  for (const extras of variants) {
    const next = managed(2, exception.text, extras)
    const result = searchKnowledge(snapshot(rule, next), { ...enabled, mode: 'lexical' })
    assert.equal(result.hits[0]?.id, rule.id)
    assert.equal(result.hits[0]?.continuation, undefined, JSON.stringify(extras))
    assert.equal(result.omitted.continuation, 0)
  }
})

test('manual, observational and merely related anchors do not gain a continuation', () => {
  const anchors: Partial<KnowledgeRecord>[] = [{ id: 'curated' }, { kind: 'ticket' }]
  for (const extras of anchors) {
    const { kind = 'rule' } = extras
    const view = snapshot(managed(1, rule.text, extras), managed(2, exception.text, { kind }))
    assert.equal(searchKnowledge(view, enabled).hits[0]?.continuation, undefined)
  }
  const parent = managed(1, 'Estorno integral.')
  const child = managed(8, rule.text, { source: 'other', derivedFrom: [parent.id] })
  const related = searchKnowledge(snapshot(parent, exception, child), enabled)
  const linked = related.hits.find((hit) => hit.id === parent.id)
  assert.equal(linked?.via?.relation, 'referencedBy')
  assert.equal(linked?.continuation, undefined)
})

test('a continuation neither repeats a returned line nor expands recursively', () => {
  const direct = managed(2, 'Exceto ao cancelar venda faturada.')
  const repeated = searchKnowledge(snapshot(rule, direct), enabled)
  assert.equal(repeated.hits.length, 2)
  assert.ok(repeated.hits.every((hit) => !hit.continuation))
  const chain = snapshot(rule, exception, managed(3, 'Salvo autorização do gerente.'))
  const result = searchKnowledge(chain, enabled)
  assert.equal(result.hits[0]?.continuation?.line, 2)
  assert.doesNotMatch(result.context, /gerente/)
})

test('a synonym match is eligible and conflicts on the anchor remain visible', () => {
  const term = managed(20, 'Vocabulário', { claim: { key: 'term:desfazer', value: 'cancelar' } })
  const alias = searchKnowledge(snapshot(term, rule, exception), { ...enabled, text: 'desfazer' })
  assert.equal(alias.hits[0]?.via?.relation, 'equivalent')
  assert.equal(alias.hits[0]?.continuation?.id, exception.id)

  const first = managed(1, rule.text, { claim: { key: 'stock', value: 'returned' } })
  const second = managed(9, 'Outra posição', { claim: { key: 'stock', value: 'kept' } })
  const view = snapshot(first, exception, second)
  view.conflicts = [{ key: 'stock', ids: [first.id, second.id] }]
  const result = searchKnowledge(view, enabled)
  assert.deepEqual(result.conflicts, searchKnowledge(view, query).conflicts)
  assert.equal(result.conflicts.length, 1)
  assert.deepEqual(result.hits[0]?.conflicts, [second.id])
  assert.equal(result.hits[0]?.continuation?.id, exception.id)
})

test('the default output is unchanged and the option accepts only booleans', () => {
  const view = snapshot(rule, exception)
  const base = searchKnowledge(view, query)
  assert.deepEqual(searchKnowledge(view, { ...query, continuation: false }), base)
  assert.deepEqual(Object.keys(base.omitted), ['inactive', 'budget', 'limit'])
  assert.doesNotMatch(base.context, /continuation|Exceto/)
  for (const continuation of ['true', 1, null]) {
    const invalid = { ...query }
    Object.assign(invalid, { continuation })
    assert.throws(() => searchKnowledge(view, invalid), /boolean continuation/)
  }
})

test('the exact budget fits and one character less counts a skipped continuation', () => {
  const view = snapshot(rule, exception)
  const base = searchKnowledge(view, query)
  const full = searchKnowledge(view, enabled)
  const exact = searchKnowledge(view, { ...enabled, maxChars: full.usedChars })
  assert.equal(exact.context, full.context)
  const short = searchKnowledge(view, { ...enabled, maxChars: full.usedChars - 1 })
  assert.equal(short.context, base.context)
  assert.equal(short.omitted.continuation, 1)
  assert.equal(short.omitted.budget, 0)
})

test('no budget or limit lets a continuation displace a hit or exceed the maximum', () => {
  const view = snapshot(
    rule,
    managed(2, 'Exceto pedido "faturado" 🧾, com detalhes. ' + 'x'.repeat(200)),
    managed(5, 'Cancelar venda parcial devolve apenas o item.'),
    managed(6, 'Salvo item perecível.'),
  )
  const total = searchKnowledge(view, enabled).usedChars
  for (const limit of [1, 5]) {
    for (let maxChars = 1; maxChars <= total; maxChars++) {
      const base = searchKnowledge(view, { ...query, limit, maxChars })
      const result = searchKnowledge(view, { ...enabled, limit, maxChars })
      const { continuation, ...omitted } = result.omitted
      const attached = result.hits.filter((hit) => hit.continuation).length
      const hits = result.hits.map(({ continuation: _attached, ...hit }) => hit)
      assert.deepEqual(hits, base.hits)
      assert.deepEqual(omitted, base.omitted)
      assert.equal(attached + (continuation ?? 0), hits.length)
      assert.ok(result.context.length <= maxChars)
      assert.equal(result.usedChars, result.context.length)
    }
  }
})

test('the catalog flow and CLI expose the option without promoting it or reading other sources', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qa-continuation-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const save = (path: string, value: unknown) =>
    writeFileSync(join(root, path), JSON.stringify(value))
  mkdirSync(join(root, 'inputs'))
  writeFileSync(join(root, 'inputs/manual.md'), rule.text + '\n' + exception.text)
  writeFileSync(join(root, 'inputs/other.md'), rule.text + '\nExceto segredo reservado.')
  const owner = { organization: 'north', product: 'sales', version: '2' }
  const sources = ['manual', 'other'].map((id) => {
    return { id, kind: 'rule', component: 'app', revision: 'r1', path: 'inputs/' + id + '.md' }
  })
  const grant = { ...owner, asOf: '2026-12-14', blind: false, sources: ['manual'] }
  save('scope.json', grant)
  save('catalog.json', { products: [{ ...owner, name: 'Sales', sources }] })
  const { token } = preview(root, grant, 'catalog.json')
  assert.ok(token)
  applyPreview(root, grant, 'catalog.json', token)

  const view = readCollection(root, grant, 'catalog.json')
  const result = taskContext(view, 'plan', enabled)
  assert.equal(result.hits[0]?.continuation?.text, exception.text)
  assert.deepEqual(result.citations, taskContext(view, 'plan', query).citations)
  assert.doesNotMatch(JSON.stringify(result), /segredo/)

  function invoke(action: string, ...args: string[]) {
    const command = ['--import', 'tsx', 'scripts/knowledge.ts', action, root, 'scope.json', ...args]
    const response = spawnSync(process.execPath, command, { encoding: 'utf8' })
    assert.equal(response.status, 0, response.stderr)
    return response.stdout
  }
  const commands = [
    ['query', query.text],
    ['context', 'catalog.json', 'plan', query.text],
  ] as const
  for (const [action, ...args] of commands) {
    assert.doesNotMatch(invoke(action, ...args), /"continuation"/)
    assert.match(invoke(action, ...args, '--continuation'), /"relation": "following-line"/)
  }
})
