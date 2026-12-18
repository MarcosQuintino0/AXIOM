import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  classificar,
  ENGENHARIA,
  gerarPerfil,
  SEGURANCA,
  USO,
  verificarLinks,
} from '../../scripts/perfis.js'

const raiz = fileURLToPath(new URL('../..', import.meta.url))
const temporarias: string[] = []
const vazia = (): string => {
  const pasta = mkdtempSync(join(tmpdir(), 'qa-perfis-'))
  temporarias.push(pasta)
  return pasta
}
after(() => temporarias.forEach((pasta) => rmSync(pasta, { recursive: true, force: true })))

const textos = (pasta: string, manifesto: { arquivos: { caminho: string }[] }): string =>
  manifesto.arquivos
    .filter(({ caminho }) => caminho.endsWith('.md'))
    .map(({ caminho }) => readFileSync(join(pasta, caminho), 'utf8'))
    .join('\n')

describe('perfis portáteis', () => {
  it('classifica as 29 skills em 21 de uso, 5 de engenharia e 3 restritas', () => {
    const mapa = classificar(raiz)
    assert.equal(Object.keys(mapa).length, 29)
    assert.deepEqual([USO.length, ENGENHARIA.length, SEGURANCA.length], [21, 5, 3])
  })

  it('gera o perfil de uso sem manutenção, permissões do autor ou links quebrados', () => {
    const saida = vazia()
    const manifesto = gerarPerfil(raiz, 'uso', saida)
    const skills = readdirSync(join(saida, 'skills')).sort()
    assert.deepEqual(skills, [...USO].sort())
    assert.equal(manifesto.encaminhamentosRemovidos, 18)
    assert.ok(!existsSync(join(saida, 'AGENTS.md')))
    assert.ok(!existsSync(join(saida, 'docs', 'governanca')))
    assert.ok(!existsSync(join(saida, 'docs', 'engenharia')))
    const texto = textos(saida, manifesto)
    assert.doesNotMatch(texto, /desenvolver o próprio QA Intelligence, siga/u)
    assert.doesNotMatch(texto, /\]\([^)]*AGENTS\.md\)/u)
    assert.doesNotMatch(texto, /\]\([^)]*qa-(?:desenvolver|seguranca)[^)]*\)/u)
    assert.doesNotMatch(texto, /qa-desenvolver/u)
    assert.match(texto, /mantenha o Git somente leitura/u)
    assert.deepEqual(verificarLinks(saida), [])
    assert.ok(existsSync(join(saida, 'perfil.json')))
  })

  it('gera o perfil de engenharia sem skills restritas nem regras de push do autor', () => {
    const saida = vazia()
    const manifesto = gerarPerfil(raiz, 'engenharia', saida)
    assert.deepEqual(readdirSync(join(saida, 'skills')).sort(), [...ENGENHARIA].sort())
    assert.equal(manifesto.encaminhamentosRemovidos, 0)
    assert.ok(!existsSync(join(saida, 'AGENTS.md')))
    assert.ok(!existsSync(join(saida, 'docs', 'seguranca')))
    assert.ok(!existsSync(join(saida, 'docs', 'governanca')))
    assert.doesNotMatch(textos(saida, manifesto), /\]\([^)]*AGENTS\.md\)/u)
    assert.deepEqual(verificarLinks(saida), [])
  })

  it('recusa saída não vazia ou dentro do checkout', () => {
    const ocupada = vazia()
    writeFileSync(join(ocupada, 'x.txt'), 'x')
    assert.throws(() => gerarPerfil(raiz, 'uso', ocupada), /pasta vazia/u)
    assert.throws(() => gerarPerfil(raiz, 'uso', join(raiz, 'tmp-perfil')), /fora do checkout/u)
  })
})
