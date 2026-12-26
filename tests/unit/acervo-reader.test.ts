import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { readCommand } from '../../scripts/acervo/read-command.js'
import { readAcervo } from '../../scripts/acervo/reader.js'
import type {
  KnowledgeItem,
  KnowledgeRecord,
  KnowledgeScope,
} from '../../src/context/knowledge/index.js'
import { lineId } from '../../src/context/knowledge/merge.js'
import { applyPreview, preview } from '../../src/context/knowledge/onboarding.js'
import { authorizedView } from '../../src/context/knowledge/view.js'
import { taskContext } from '../../src/modules/knowledge/task.js'

const scope: KnowledgeScope = {
  organization: 'north',
  product: 'store',
  version: '1',
  asOf: '2026-12-25',
  sources: ['manual', 'web'],
  blind: false,
}

function lines(source: string, kind: 'document' | 'code', texts: string[]): KnowledgeItem[] {
  return texts.map((text, index) => ({
    id: lineId(source, index + 1),
    source,
    kind,
    origin: `inputs/${source}.txt · ${source}@r3`,
    line: index + 1,
    version: '1',
    text,
  }))
}

/** Use the real grant, so gaps, conflicts and digests are computed as in production. */
function collection(manual: string[], revoked: string[] = []) {
  const items = [...lines('manual', 'document', manual), ...lines('web', 'code', ['refund()'])]
  const { asOf, version } = scope
  const snapshot = { asOf, version, revision: 4, items, removed: [], unavailable: [] }
  return { ...authorizedView(scope, snapshot, new Set(revoked)), excluded: [] as string[] }
}

const mixed = Array.from({ length: 40 }, (_, index) =>
  index % 3 ? `Refund "case" ${index}` : `Refund case ${index} ${'detail '.repeat(150)}end`,
)

test('the ordinary context stays first and spare budget adds whole, traceable proofs', () => {
  const view = collection(mixed)
  const records = new Map(view.items.map((item) => [item.digest, item]))
  for (const limit of [3, 100]) {
    const ordinary = taskContext(view, 'investigate', { text: 'refund', limit, maxChars: 6000 })
    const result = readAcervo(view, 'refund', limit)
    const digests = result.proofs.map((proof) => proof[3])
    assert.equal(result.baseline, ordinary.hits.length)
    assert.deepEqual(
      digests.slice(0, result.baseline),
      ordinary.hits.map((hit) => hit.digest),
    )
    assert.equal(new Set(digests).size, digests.length)
    assert.ok(JSON.stringify(result).length <= 6000)
    assert.ok(result.proofs.length <= limit)
    if (limit === 100) assert.ok(result.proofs.length > result.baseline)
    for (const [index, line, text, digest] of result.proofs) {
      const { source: id, origin, kind, ...item } = records.get(digest) ?? assert.fail()
      assert.deepEqual([line, text], [item.line, item.text])
      const role = kind === 'document' ? 'reference' : 'observation'
      const cited: unknown = JSON.parse(JSON.stringify(result.sources[index]))
      assert.deepEqual(cited, { id, origin, kind, role })
    }
    assert.equal(result.incomplete, true)
    assert.equal(result.omitted, 41 - result.proofs.length)
  }
})

test('an empty answer is explicit and a complete one reports no omission', () => {
  const view = collection(['Refund deadline is seven days'])
  const none = readAcervo(view, 'warranty')
  assert.deepEqual([none.empty, none.incomplete, none.omitted, none.proofs], [true, false, 0, []])
  const all = readAcervo(view, 'refund')
  assert.deepEqual([all.empty, all.incomplete, all.omitted], [false, false, 0])
  assert.equal(all.revision, 4)
})

test('a budget that cannot hold the ordinary references fails instead of dropping them', () => {
  const view = collection(['Refund deadline is seven days'])
  const { usedChars } = taskContext(view, 'investigate', { text: 'deadline' })
  assert.throws(() => readAcervo(view, 'deadline', 100, usedChars), /1 referência.*não cabe/)
  assert.throws(() => readAcervo(view, 'deadline', 100, 1), /não cabe/)
  assert.throws(() => readAcervo(view, 'deadline', 101), /limit between 1 and 100/)
})

test('any unsupported record or incomplete grant refuses the whole collection', () => {
  const view = collection(['Refund deadline is seven days'])
  const [first, ...rest] = view.items
  assert.ok(first)
  const changes: Partial<KnowledgeRecord>[] = [
    { stale: true },
    { id: 'manual:1' },
    { origin: 'manual.md' },
    { kind: 'decision' },
    { claim: { key: 'refund.days', value: '7' } },
    { derivedFrom: [lineId('web', 1)] },
  ]
  for (const change of changes) {
    const items = [{ ...first, ...change }, ...rest]
    // The question matches nothing, so the refusal cannot depend on what the search returned.
    assert.throws(() => readAcervo({ ...view, items }, 'warranty'), /registros.*knowledge/)
  }
  const conflicts = [{ key: 'refund.days', ids: [first.id] }]
  assert.throws(() => readAcervo({ ...view, conflicts }, 'refund'), /conflitos/)
  assert.throws(() => readAcervo({ ...view, excluded: ['private'] }, 'refund'), /excluídas/)
  assert.throws(() => readAcervo(collection(['Refund'], ['web']), 'refund'), /lacunas/)
})

test('the command reads a synchronized collection and returns the measured line', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'acervo-read-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const { organization, product, version } = scope
  const grant = { ...scope, sources: ['manual'] }
  const source = { id: 'manual', component: 'web', revision: 'r3', kind: 'document' }
  const sources = [{ ...source, path: 'inputs/manual.md' }]
  const catalog = { products: [{ organization, product, version, name: 'Store', sources }] }
  mkdirSync(join(root, 'inputs'))
  writeFileSync(join(root, 'inputs/manual.md'), '# Prazo\n\nO reembolso ocorre em 7 dias.\n')
  writeFileSync(join(root, 'scope.json'), JSON.stringify(grant))
  writeFileSync(join(root, 'catalog.json'), JSON.stringify(catalog))
  const args = [root, 'scope.json', 'catalog.json', 'reembolso']
  assert.throws(() => readCommand(args), /lacunas/)
  const { token } = preview(root, grant, 'catalog.json')
  assert.ok(token)
  applyPreview(root, grant, 'catalog.json', token)
  const output = readCommand([...args, '--limit', '1', '--max-chars', '2000'])
  assert.ok(output.length <= 2000 && !output.includes('\n'))
  const { proofs } = JSON.parse(output) as ReturnType<typeof readAcervo>
  assert.deepEqual(proofs[0]?.slice(0, 3), [0, 3, 'O reembolso ocorre em 7 dias.'])
  assert.throws(() => readCommand([...args, '--limit', 'x']), /limit between/)
  assert.throws(() => readCommand([...args, '--organized']), /organized/)
})
