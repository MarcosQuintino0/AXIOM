import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { applyPreparation, previewPreparation } from '../../scripts/acervo/preparation.js'
import { readKnowledgeScope } from '../../src/context/knowledge/index.js'
import { applyPreview, readCollection } from '../../src/context/knowledge/onboarding.js'

const config = {
  organization: 'north',
  product: 'sales',
  version: '2',
  asOf: '2026-12-25',
  component: 'web',
  revision: 'r3',
  blind: false,
  folders: 'all',
}

function fixture(t: TestContext) {
  const base = mkdtempSync(join(tmpdir(), 'acervo-'))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const qa = join(base, 'qa')
  const original = join(base, 'original')
  mkdirSync(qa)
  mkdirSync(original)
  const save = (path: string, content: string | Uint8Array) => {
    const file = join(original, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, content)
  }
  const configure = (changes: object = {}) =>
    writeFileSync(join(qa, 'config.json'), JSON.stringify({ ...config, ...changes }))
  configure()
  const propose = () => previewPreparation(qa, original, 'config.json')
  const apply = (token: string) => applyPreparation(qa, original, 'config.json', token)
  return { base, qa, original, save, configure, propose, apply }
}

test('the first preparation preserves bytes, paths and lines without importing', async (t) => {
  const { qa, original, save, propose, apply } = fixture(t)
  const manual = '\uFEFF# Reembolso\r\n\r\nO prazo é de 7 dias.\r\n'
  save('docs/reembolso.md', manual)
  save('src/reembolso/prazo.ts', 'export const prazo = 7\n')
  save('tests/reembolso.test.ts', 'export const caso = 1\n')
  const proposal = await propose()
  assert.deepEqual(readdirSync(qa), ['config.json'])
  assert.equal(proposal.partial, false)
  assert.equal(proposal.journeys.length, 1)
  assert.deepEqual(proposal.journeys[0]?.titles, ['Reembolso'])
  assert.deepEqual(proposal.sources.map(({ kind }) => kind).sort(), ['code', 'document', 'test'])
  assert.deepEqual(await propose(), proposal)
  assert.ok(proposal.token)
  const result = await apply(proposal.token)
  assert.deepEqual(result.issues, [])
  assert.equal(existsSync(join(result.folder, '.qa')), false)
  const copy = join(result.folder, 'inputs/docs/reembolso.md')
  assert.deepEqual(readFileSync(copy), readFileSync(join(original, 'docs/reembolso.md')))
  assert.ok(result.knowledgeToken)
  const scope = readKnowledgeScope(result.folder, 'scope.json')
  applyPreview(result.folder, scope, 'catalog.json', result.knowledgeToken)
  const { items } = readCollection(result.folder, scope, 'catalog.json')
  const rule = items.find(({ text }) => text === 'O prazo é de 7 dias.')
  assert.equal(rule?.line, 3)
  assert.equal(rule?.origin, 'inputs/docs/reembolso.md · web@r3')
  assert.equal(
    items.some(({ claim }) => claim),
    false,
  )
  await assert.rejects(apply(proposal.token), /já existe/)
})

test('unsafe sources are withheld with an explicit reason', async (t) => {
  const { save, propose } = fixture(t)
  save('docs/ok.md', 'Texto comum')
  save('docs/sinonimos.md', 'Texto\n  @claim term:nota=fatura')
  save('docs/acesso.md', 'password: exemplo-sintetico')
  save('docs/binario.txt', Buffer.from([65, 0, 66]))
  save('docs/latin.txt', Buffer.from([0xe9, 0x20]))
  save('.env', 'A=1')
  save('node_modules/lib/index.js', 'export {}')
  const proposal = await propose()
  assert.deepEqual(
    proposal.sources.map(({ path }) => path),
    ['docs/ok.md'],
  )
  assert.equal(proposal.partial, true)
  const reasons = new Map(proposal.omissions.map(({ reason, paths }) => [reason, paths]))
  assert.deepEqual(reasons.get('declaração @claim exige revisão manual'), ['docs/sinonimos.md'])
  assert.deepEqual(reasons.get('possível segredo ou caractere de controle'), ['docs/acesso.md'])
  assert.deepEqual(reasons.get('conteúdo binário'), ['docs/binario.txt'])
  assert.deepEqual(reasons.get('texto fora de UTF-8'), ['docs/latin.txt'])
  assert.deepEqual(reasons.get('caminho privado ou inseguro'), ['.env'])
  assert.deepEqual(reasons.get('pasta gerada ou de dependências'), ['node_modules'])
  assert.doesNotMatch(JSON.stringify(proposal), /exemplo-sintetico/)
})

test('a provisional inventory can show code without a manual but cannot authorize a copy', async (t) => {
  const { qa, save, configure, propose, apply } = fixture(t)
  save('src/cart.ts', 'export const limit = 3')
  const confirmed = await propose()
  assert.ok(confirmed.token)
  configure({ version: null })
  const draft = await propose()
  assert.equal(draft.provisional, true)
  assert.equal(draft.identity.version, null)
  assert.equal(draft.sources[0]?.kind, 'code')
  assert.equal(draft.token, null)
  assert.equal(draft.destination, null)
  await assert.rejects(apply(confirmed.token), /alterada/)
  assert.deepEqual(readdirSync(qa), ['config.json'])
  configure({ version: undefined })
  await assert.rejects(propose())
})

test('a changed original or identity invalidates the token without writing', async (t) => {
  const { qa, save, configure, propose, apply } = fixture(t)
  save('docs/prazo.md', 'Prazo de 7 dias')
  const { token } = await propose()
  assert.ok(token)
  save('docs/prazo.md', 'Prazo de 9 dias')
  await assert.rejects(apply(token), /alterada/)
  save('docs/prazo.md', 'Prazo de 7 dias')
  configure({ revision: 'r4' })
  await assert.rejects(apply(token), /alterada/)
  assert.deepEqual(readdirSync(qa), ['config.json'])
})

test('missing grants, blind missions and overlapping roots are rejected', async (t) => {
  const { base, qa, original, save, configure, propose } = fixture(t)
  save('docs/a.md', 'Permitido')
  save('src/b.ts', 'export {}')
  for (const blind of [true, undefined]) {
    configure({ blind })
    await assert.rejects(previewPreparation(qa, join(base, 'ausente'), 'config.json'), /Blind/)
  }
  for (const folders of [undefined, [], ['../qa'], ['.git']]) {
    configure({ folders })
    await assert.rejects(propose(), /[Pp]asta/)
  }
  configure({ folders: ['docs'] })
  assert.deepEqual(
    (await propose()).sources.map(({ path }) => path),
    ['docs/a.md'],
  )
  await assert.rejects(previewPreparation(qa, base, 'config.json'), /separadas/)
  mkdirSync(join(qa, '.git'))
  await assert.rejects(previewPreparation(qa, original, 'config.json'), /repositório Git/)
})

test('links are not followed and an incomplete listing blocks the preparation', async (t) => {
  const { base, original, save, configure, propose } = fixture(t)
  save('docs/a.md', 'Permitido')
  const outside = join(base, 'fora')
  mkdirSync(outside)
  writeFileSync(join(outside, 'externo.md'), 'Conteúdo externo')
  symlinkSync(outside, join(original, 'atalho'), 'junction')
  const proposal = await propose()
  assert.deepEqual(proposal.omissions, [{ reason: 'link simbólico', count: 1, paths: ['atalho'] }])
  assert.equal(proposal.sources.length, 1)
  for (const folder of ['atalho', 'inexistente']) {
    configure({ folders: ['docs', folder] })
    const blocked = await propose()
    assert.equal(blocked.token, null)
    assert.equal(blocked.blockers.length, 1)
  }
})

test('the sample respects its limit, favors the objective and reports the rest', async (t) => {
  const { save, configure, propose } = fixture(t)
  for (let index = 0; index < 90; index += 1) save(`docs/area${index}.md`, `Texto ${index}`)
  save('docs/zelo.md', '# Cancelamento de pedido\n\nRegra')
  configure({ objective: 'Como cancelar uma compra' })
  const proposal = await propose()
  assert.equal(proposal.sources.length, 80)
  assert.equal(proposal.sources[0]?.path, 'docs/zelo.md')
  assert.equal(proposal.outsideSample.length, 11)
  assert.equal(proposal.partial, true)
  assert.ok(proposal.token)
})
