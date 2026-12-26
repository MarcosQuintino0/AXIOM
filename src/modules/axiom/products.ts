import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'

import { isRecord } from '../../contracts/record.js'
import { authorizedOrigin } from './probes.js'
import { validProject } from './sources.js'

type Host = 'github' | 'gitlab'
export type Role = 'product' | 'tests'

export interface Repository {
  /** `owner/name`, as the host writes it. */
  name: string
  host: Host
  role: Role
  /** Absolute path of the local clone, or empty when there is none. */
  folder: string
}
export interface Product {
  /** Short name used in the address. It never changes, so the history stays linked. */
  id: string
  name: string
  /** Loopback origin of the lab, or empty. */
  base: string
  repositories: Repository[]
}

/** Address of the simulated investigations. No registered product can take it. */
export const marketId = 'mercado-demo'
const reserved = new Set(['demo', marketId])
const maxRepositories = 12
const text = (value: unknown, max: number) => {
  if (typeof value !== 'string' || value.length > max || /\p{Cc}/u.test(value))
    throw new Error('Texto inválido no cadastro.')
  return value.trim()
}

/** Validate one repository typed by the operator or read from the file. */
export function checkRepository(value: unknown): Repository {
  if (!isRecord(value)) throw new Error('Repositório inválido.')
  const name = text(value.name, 255)
  const folder = text(value.folder ?? '', 400)
  const { host, role } = value
  if (!validProject(name) || (host === 'github' && name.split('/').length !== 2))
    throw new Error('Escreva o repositório como dono/nome.')
  if (host !== 'github' && host !== 'gitlab') throw new Error('Escolha GitHub ou GitLab.')
  if (role !== 'product' && role !== 'tests') throw new Error('Escolha o papel do repositório.')
  if (folder && !isAbsolute(folder)) throw new Error('A pasta precisa do caminho completo.')
  return { name, host, role, folder }
}

const slug = (name: string) =>
  name
    .normalize('NFD')
    .replaceAll(/\p{Mn}/gu, '')
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .slice(0, 40)
    .replaceAll(/^-|-$/g, '')

function checkProduct(value: unknown): Product {
  if (!isRecord(value) || !Array.isArray(value.repositories)) throw new Error('Produto inválido.')
  const id = text(value.id, 40)
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) throw new Error('Produto inválido.')
  return {
    id,
    name: text(value.name, 80),
    base: checkBase(value.base),
    repositories: value.repositories.slice(0, maxRepositories).map(checkRepository),
  }
}
function checkBase(value: unknown) {
  const base = text(value ?? '', 60).replace(/\/$/, '')
  // The origin drops port 80, which would no longer be accepted in the next reading.
  if (base) authorizedOrigin(base)
  return base
}

/** Products of this computer, kept in one readable file in the AXIOM folder. */
export class Registry {
  private readonly path: string
  private items: Product[]
  constructor(folder: string) {
    this.path = join(folder, 'products.json')
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    const data: unknown = existsSync(this.path) ? JSON.parse(readFileSync(this.path, 'utf8')) : []
    if (!Array.isArray(data)) throw new Error('Cadastro de produtos inválido: ' + this.path)
    this.items = data.map(checkProduct)
  }
  list(): readonly Product[] {
    return this.items
  }
  find(id: string) {
    return this.items.find((item) => item.id === id)
  }
  add(input: { name: string; base: string }) {
    const name = text(input.name, 80)
    const id = slug(name)
    if (!id) throw new Error('Escreva o nome do produto.')
    if (reserved.has(id) || this.find(id)) throw new Error('Já existe um produto com esse nome.')
    const product: Product = { id, name, base: checkBase(input.base), repositories: [] }
    this.save([...this.items, product])
    return product
  }
  /** One repository belongs to one product, so that results are never mixed. */
  connect(id: string, value: unknown) {
    const product = this.need(id)
    const next = checkRepository(value)
    const same = (item: Repository) =>
      item.host === next.host && item.name.toLowerCase() === next.name.toLowerCase()
    const owner = this.items.find((item) => item.repositories.some(same))
    if (owner && owner.id !== id)
      throw new Error(`Este repositório já pertence ao produto ${owner.name}.`)
    if (!owner && product.repositories.length >= maxRepositories)
      throw new Error(`Cada produto aceita até ${maxRepositories} repositórios.`)
    const name = next.name.toLowerCase()
    if (product.repositories.some((item) => !same(item) && item.name.toLowerCase() === name))
      throw new Error('Este produto já tem um repositório com esse nome em outro serviço.')
    const others = product.repositories.filter((item) => !same(item))
    return this.replace({ ...product, repositories: [...others, next] })
  }
  disconnect(id: string, name: string) {
    const product = this.need(id)
    return this.replace({
      ...product,
      repositories: product.repositories.filter((item) => item.name !== name),
    })
  }
  private need(id: string) {
    const product = this.find(id)
    if (!product) throw new Error('Produto não encontrado.')
    return product
  }
  private replace(product: Product) {
    this.save(this.items.map((item) => (item.id === product.id ? product : item)))
    return product
  }
  private save(items: Product[]) {
    const draft = this.path + '.tmp'
    writeFileSync(draft, JSON.stringify(items, undefined, 2), { mode: 0o600 })
    renameSync(draft, this.path)
    this.items = items
  }
}
