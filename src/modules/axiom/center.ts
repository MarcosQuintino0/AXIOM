import { randomUUID } from 'node:crypto'

import { Gate } from './guard.js'
import { marketId, type Product, Registry } from './products.js'
import { type Options, Workspace } from './workspace.js'

/** Message shown once after an operation, with what the person had typed. */
export interface Notice {
  tone: 'pass' | 'warn'
  text: string
  values: URLSearchParams
}

/** Profile of a registered product. Its tickets are only the simulated ones for now. */
function profileOf(product: Product) {
  const tests = product.repositories.filter((item) => item.role === 'tests')
  return {
    product: product.name,
    base: product.base,
    scopes: [],
    sources: {
      zoho: {},
      ids: [],
      projects: tests.map((item) => item.name),
      github: tests.filter((item) => item.host === 'github').map((item) => item.name),
    },
  }
}
/** Workspace of one registered product, with its own history. */
export const productSpace = (product: Product, options: Omit<Options, 'demo'>) =>
  new Workspace(profileOf(product), { ...options, demo: false }, product)

/** Every product of this computer. Each one has its own workspace, address and history. */
export class Center {
  readonly registry: Registry
  readonly gate: Gate
  private readonly spaces = new Map<string, Workspace>()
  private readonly notices = new Map<string, Notice>()
  constructor(
    readonly root: Workspace,
    readonly demo?: Workspace,
    /** The simulation of investigations, with its own address and data. */
    readonly market?: Workspace,
  ) {
    this.registry = new Registry(root.options.folder)
    this.gate = new Gate(root.options.folder)
    if (demo) this.spaces.set('demo', demo)
    if (market) this.spaces.set(marketId, market)
    for (const product of this.registry.list()) this.open(product)
  }
  private open(product: Product) {
    if (this.root.product?.id === product.id) return
    this.spaces.set(product.id, productSpace(product, this.root.options))
  }
  /** The panel address serves the root. Its product also answers at its own fixed address. */
  space(id: string) {
    return !id || id === this.root.product?.id ? this.root : this.spaces.get(id)
  }
  /** Links of the product switcher. */
  entries() {
    const entry = (space: Workspace, address: string) => ({
      name: space.profile.product,
      demo: space.options.demo,
      address,
      space,
    })
    return [
      entry(this.root, this.root.product ? `/p/${this.root.product.id}/` : '/'),
      ...[...this.spaces].map(([id, space]) => entry(space, `/p/${id}/`)),
    ]
  }
  /**
   * Address of the investigations, offered only by the fictional products. A registered product
   * never links to simulated data, except through the product switcher.
   */
  missionsOf(space: Workspace) {
    if (!space.options.demo || !this.market) return
    return (space === this.market ? '' : this.addressOf(this.market)) + '?view=missions'
  }
  addressOf(space: Workspace) {
    return this.entries().find((item) => item.space === space)?.address ?? '/'
  }
  add(input: { name: string; base: string }) {
    const product = this.registry.add(input)
    this.open(product)
    return product
  }
  /** Apply a changed registration to the open workspace. */
  async update(product: Product) {
    const space = this.entries().find((item) => item.space.product?.id === product.id)?.space
    if (!space) return
    space.configure(product, profileOf(product))
    await space.sync()
  }
  tell(tone: Notice['tone'], text: string, values = new URLSearchParams()) {
    const id = randomUUID().slice(0, 8)
    this.notices.set(id, { tone, text, values })
    for (const old of [...this.notices.keys()].slice(0, -20)) this.notices.delete(old)
    return id
  }
  notice(id: string | null) {
    return this.notices.get(id ?? '')
  }
  async close() {
    await Promise.all(this.entries().map((item) => item.space.close()))
  }
}
