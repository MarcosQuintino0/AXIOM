import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { isRecord } from '../../contracts/record.js'
import type { Repository } from './products.js'

/** A ready ticket kept with the tests, to rehearse the QA process. */
export interface Sample {
  name: string
  summary: string
  title: string
  description: string
  criteria: string[]
  version: string
  /** Short codes, such as VIS-02, that appear between brackets in test names. */
  tests: string[]
}
export interface Samples {
  items: Sample[]
  /** Why there is no item. Empty when the file was read. */
  reason: string
}

const maxBytes = 64 * 1024
const maxSamples = 12
const file = 'axiom.json'

class Invalid extends Error {}

function text(value: unknown, max: number, required = false) {
  const found = value ?? ''
  if (typeof found !== 'string' || found.length > max) throw new Invalid('texto inválido')
  if (required && !found.trim()) throw new Invalid('falta o nome ou o título')
  return found.trim()
}
function list(value: unknown, max: number) {
  const found = value ?? []
  if (!Array.isArray(found) || found.length > 12) throw new Invalid('lista inválida')
  return found.map((item) => text(item, max)).filter(Boolean)
}
function sample(value: unknown): Sample {
  if (!isRecord(value)) throw new Invalid('cenário inválido')
  return {
    name: text(value.nome, 80, true),
    summary: text(value.resumo, 300),
    title: text(value.titulo, 200, true),
    description: text(value.descricao, 4000),
    criteria: list(value.criterios, 500),
    version: text(value.versao, 100),
    tests: list(value.testes, 40),
  }
}
function parse(path: string) {
  const info = statSync(path)
  if (!info.isFile() || info.size > maxBytes) throw new Invalid('arquivo maior que 64 KB')
  const data: unknown = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
  if (!isRecord(data) || !Array.isArray(data.chamados))
    throw new Invalid('falta a lista "chamados"')
  if (data.chamados.length > maxSamples) throw new Invalid(`mais de ${maxSamples} cenários`)
  return data.chamados.map(sample)
}
function failure(error: unknown) {
  if (error instanceof Invalid) return `O arquivo ${file} não foi aceito: ${error.message}.`
  if (error instanceof SyntaxError) return `O arquivo ${file} não é um JSON válido.`
  const missing = error instanceof Error && 'code' in error && error.code === 'ENOENT'
  return missing
    ? `O repositório de testes não tem o arquivo ${file}.`
    : `Não foi possível ler o arquivo ${file}.`
}

/** The test repository whose local clone runs the tests. */
export const testsClone = (repositories: readonly Repository[]) =>
  repositories.find((item) => item.role === 'tests' && item.folder)

/** Read the ready tickets of the local clone. It never throws. */
export function readSamples(repositories: readonly Repository[]): Samples {
  const clone = testsClone(repositories)
  if (!clone)
    return { items: [], reason: 'Nenhum repositório de testes tem pasta local informada.' }
  try {
    return { items: parse(join(clone.folder, file)), reason: '' }
  } catch (error) {
    return { items: [], reason: failure(error) }
  }
}
