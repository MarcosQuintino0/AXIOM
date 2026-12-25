import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import type { Repository } from '../../src/modules/axiom/products.js'
import { readSamples } from '../../src/modules/axiom/samples.js'

function clone(context: TestContext, content?: string) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-samples-'))
  context.after(() => rmSync(folder, { recursive: true, force: true }))
  if (content !== undefined) writeFileSync(join(folder, 'axiom.json'), content)
  const repository: Repository = { name: 'acme/shop-qa', host: 'github', role: 'tests', folder }
  return repository
}
const scenario = {
  nome: 'Regra nova',
  resumo: 'Com defeito',
  titulo: 'Impedir data antiga',
  descricao: 'Recusar.\nExplicar.',
  criterios: ['Recusa', 'Aceita a mesma data'],
  versao: '1.2.0',
  testes: ['VIS-02'],
}
const file = (...chamados: unknown[]) => JSON.stringify({ chamados })

test('ready tickets of the clone are read, with or without a byte order mark', (context) => {
  for (const content of [file(scenario), '\uFEFF' + file(scenario)]) {
    const { items, reason } = readSamples([clone(context, content)])
    assert.equal(reason, '')
    assert.deepEqual(items, [
      {
        name: 'Regra nova',
        summary: 'Com defeito',
        title: 'Impedir data antiga',
        description: 'Recusar.\nExplicar.',
        criteria: ['Recusa', 'Aceita a mesma data'],
        version: '1.2.0',
        tests: ['VIS-02'],
      },
    ])
  }
  const minimal = readSamples([clone(context, file({ nome: 'A', titulo: 'B' }))])
  assert.deepEqual(minimal.items[0]?.criteria, [])
  assert.equal(minimal.items[0]?.version, '')
})

test('any problem gives an empty list and a reason, never an exception', (context) => {
  const cases: [string, RegExp][] = [
    ['{', /não é um JSON válido/],
    ['[]', /falta a lista/],
    ['{"chamados":{}}', /falta a lista/],
    [file(null), /cenário inválido/],
    [file({ titulo: 'x' }), /falta o nome ou o título/],
    [file({ ...scenario, titulo: 1 }), /texto inválido/],
    [file({ ...scenario, titulo: 'x'.repeat(201) }), /texto inválido/],
    [file({ ...scenario, criterios: 'um' }), /lista inválida/],
    [file({ ...scenario, testes: Array(13).fill('A') }), /lista inválida/],
    [file(...Array<unknown>(13).fill(scenario)), /mais de 12 cenários/],
    [file(scenario) + ' '.repeat(64 * 1024), /maior que 64 KB/],
  ]
  for (const [content, expected] of cases) {
    const found = readSamples([clone(context, content)])
    assert.deepEqual(found.items, [])
    assert.match(found.reason, expected)
  }
})

test('a missing file, folder or test repository is explained', (context) => {
  assert.match(readSamples([clone(context)]).reason, /não tem o arquivo axiom\.json/)
  const folder = clone(context)
  mkdirSync(join(folder.folder, 'axiom.json'))
  assert.deepEqual(readSamples([folder]).items, [])
  const none = readSamples([
    { ...folder, role: 'product' },
    { ...folder, folder: '' },
  ])
  assert.match(none.reason, /Nenhum repositório de testes tem pasta local/)
  assert.match(readSamples([]).reason, /Nenhum repositório/)
})
