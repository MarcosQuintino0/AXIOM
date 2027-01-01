/** How AXIOM brings one product up by itself. A person approves it once, outside of the product. */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { isRecord } from '../../../contracts/record.js'

export interface Preparation {
  command: string[]
  env: Record<string, string>
}
export interface Service {
  name: string
  /** Repository of the registration, as `owner/name`. */
  repository: string
  prepare: Preparation[]
  start: string[]
  /** Path that answers when the service is ready. */
  ready: string
  env: Record<string, string>
}
/** Another way of running the same build, such as another database or a feature turned on. */
export interface Setup {
  description: string
  /** Added to the variables of every service. */
  env: Record<string, string>
}
export interface Recipe {
  /** What the investigator must know to use the product. */
  description: string
  /** The first service is the main address. */
  services: Service[]
  /** Test people and what each one is for. */
  people: Record<string, string>
  /** Commands that keep the initial data in the data folder, when the product keeps it elsewhere. */
  save: Preparation[]
  /** Commands that bring that data back before each start. */
  restore: Preparation[]
  /** How many tests run at the same time. Each one has its own start of both versions. */
  together: number
  /** Other setups by name. A test chooses one, and without a choice it runs in the usual one. */
  setups: Record<string, Setup>
  /** Address that only answers to who signed in. The proof of the recipe uses it. */
  restricted: string
  /** What the recipe turned off, such as the sending of mail. */
  turnedOff: string[]
  /** Folder of the recipe, with `receita.json` and `apoio.mjs`. */
  folder: string
}

const text = (value: unknown, name: string) => {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Receita: falta ${name}.`)
  return value
}
const texts = (value: unknown, name: string) => {
  if (!Array.isArray(value)) throw new Error(`Receita: ${name} precisa ser uma lista.`)
  return value.map((item) => text(item, name))
}
function table(value: unknown, name: string): Record<string, string> {
  if (value === undefined) return {}
  if (!isRecord(value)) throw new Error(`Receita: ${name} inválido.`)
  const simple = (item: unknown, key: string) => {
    if (typeof item === 'string') return item
    if (typeof item === 'number' || typeof item === 'boolean') return String(item)
    throw new Error(`Receita: ${name}.${key} precisa ser um texto.`)
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, simple(item, key)]))
}

/** A misspelled field would be ignored in silence, and the product would run in another way. */
function onlyKnown(value: Record<string, unknown>, known: readonly string[], place = '') {
  const strange = Object.keys(value).find((key) => !known.includes(key))
  if (strange)
    throw new Error(`Receita: "${place}${strange}" não é um campo. Use ${known.join(', ')}.`)
}

function preparations(value: unknown, name: string): Preparation[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new Error(`Receita: ${name} precisa ser uma lista.`)
  return value.map((item: unknown) => {
    if (!isRecord(item)) throw new Error(`Receita: ${name} inválido.`)
    onlyKnown(item, ['comando', 'ambiente'], `${name}.`)
    return { command: texts(item.comando, `${name}.comando`), env: table(item.ambiente, name) }
  })
}

function service(value: unknown): Service {
  if (!isRecord(value)) throw new Error('Receita: serviço inválido.')
  const fields = ['nome', 'repositorio', 'preparar', 'subir', 'pronto', 'ambiente']
  onlyKnown(value, fields, 'servicos.')
  const name = text(value.nome, 'servicos.nome')
  if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error('Receita: nome de serviço inválido.')
  return {
    name,
    repository: text(value.repositorio, 'servicos.repositorio'),
    prepare: preparations(value.preparar, 'preparar'),
    start: texts(value.subir, 'servicos.subir'),
    ready: text(value.pronto, 'servicos.pronto'),
    env: table(value.ambiente, 'servicos.ambiente'),
  }
}

function setup(value: unknown, name: string): Setup {
  if (!/^[a-z][a-z0-9-]*$/.test(name) || !isRecord(value))
    throw new Error(`Receita: configuração ${name} inválida.`)
  onlyKnown(value, ['descricao', 'ambiente'], `configuracoes.${name}.`)
  return {
    description: text(value.descricao, `configuracoes.${name}.descricao`),
    env: table(value.ambiente, `configuracoes.${name}.ambiente`),
  }
}
function setups(value: unknown, restore: readonly Preparation[]) {
  if (value === undefined) return {}
  if (!isRecord(value)) throw new Error('Receita: configuracoes inválido.')
  if (restore.length)
    throw new Error('Receita: com "repor", os dados são um só, então não há outras configurações.')
  return Object.fromEntries(Object.entries(value).map(([name, it]) => [name, setup(it, name)]))
}
/** The setup that a test asks for, or empty. It is read and never run. */
export const setupOf = (source: string) =>
  /^\s*export\s+const\s+configuracao\s*=\s*['"]([\w-]+)['"]/m.exec(source)?.[1] ?? ''

const known = [
  'descricao',
  'servicos',
  'pessoas',
  'privado',
  'guardar',
  'repor',
  'juntos',
  'configuracoes',
  'desligado',
]

/** With data kept elsewhere, two tests of one version would share them. */
function togetherOf(value: unknown, restore: readonly Preparation[]) {
  if (value === undefined) return 1
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1)
    throw new Error('Receita: "juntos" é quantos testes rodam ao mesmo tempo, um número inteiro.')
  if (value > 1 && restore.length)
    throw new Error('Receita: com "repor", os dados são um só, então "juntos" precisa ser 1.')
  return value
}

/** Validate one recipe. The message says what is missing, for whoever writes it. */
export function checkRecipe(value: unknown, folder: string): Recipe {
  if (!isRecord(value)) throw new Error('Receita inválida.')
  onlyKnown(value, known)
  const services = Array.isArray(value.servicos) ? value.servicos.map(service) : []
  if (!services.length) throw new Error('Receita: falta ao menos um serviço.')
  const save = preparations(value.guardar, 'guardar')
  const restore = preparations(value.repor, 'repor')
  if (save.length && !restore.length)
    throw new Error(
      'Receita: "guardar" precisa de "repor", senão os dados de um teste passam para o seguinte.',
    )
  if (!existsSync(join(folder, 'apoio.mjs'))) throw new Error('Receita: falta o arquivo apoio.mjs.')
  return {
    description: text(value.descricao, 'descricao'),
    services,
    people: table(value.pessoas, 'pessoas'),
    save,
    restore,
    together: togetherOf(value.juntos, restore),
    setups: setups(value.configuracoes, restore),
    restricted: value.privado === undefined ? '' : text(value.privado, 'privado'),
    turnedOff: value.desligado === undefined ? [] : texts(value.desligado, 'desligado'),
    folder,
  }
}

/** Folder of the recipe of one product, inside the private area of AXIOM. */
export const recipeFolder = (home: string, product: string) => join(home, 'receitas', product)

/** Undefined when nobody wrote the recipe of this product yet. */
export function loadRecipe(folder: string): Recipe | undefined {
  const file = join(folder, 'receita.json')
  if (!existsSync(file)) return undefined
  const data: unknown = JSON.parse(readFileSync(file, 'utf8'))
  return checkRecipe(data, folder)
}

/** Put the real values in the place of `{names}`. An unknown name is an error of the recipe. */
export const fill = (template: string, values: Readonly<Record<string, string>>) =>
  template.replaceAll(/\{([a-z][\w:-]*)\}/g, (_match, name: string) => {
    const value = values[name]
    if (value === undefined) throw new Error(`Receita: {${name}} não existe.`)
    return value
  })
