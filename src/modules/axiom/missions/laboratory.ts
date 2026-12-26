import { setTimeout as wait } from 'node:timers/promises'

import {
  acknowledge,
  applyCancel,
  createSale,
  editNote,
  needSale,
  sendReceipt,
  type Write,
} from './laboratory-effects.js'
import { readerOf } from './laboratory-reader.js'
import {
  findReceipt,
  labVersions,
  openStore,
  readInstallation,
  reinstall,
} from './laboratory-store.js'
import type { BaseName, LabOperation, Laboratory, LabReceipt } from './model.js'

export interface LaboratoryOptions {
  clock?: () => Date
  /** Milliseconds that the local gateway takes to confirm a cancellation. */
  latency?: number
}

/** First version, which accepts a second cancellation while the first one still waits. */
const unreserved = '4.18.2'

type Cancel = Extract<LabOperation, { kind: 'cancel-sale' }>

class MarketLab implements Laboratory {
  private readonly db
  private readonly clock
  private readonly latency
  private closed = false
  /** Writes in progress by operation key, so a repeated key never runs twice. */
  private readonly pending = new Map<string, Promise<LabReceipt>>()
  /** Payments being cancelled. It lives in memory, so a crash never leaves it stuck. */
  private readonly reserved = new Map<string, Promise<LabReceipt>>()

  constructor(folder: string, options: LaboratoryOptions) {
    this.db = openStore(folder)
    this.clock = options.clock ?? (() => new Date())
    this.latency = options.latency ?? 15
  }
  installation(base: BaseName) {
    return readInstallation(this.db, base)
  }
  install(base: BaseName, version: string) {
    if (!labVersions.includes(version)) throw new Error(`Unknown version: ${version}`)
    reinstall(this.db, base, version)
    return this.installation(base)
  }
  reader(base: BaseName) {
    return readerOf(this.db, base)
  }
  find(base: BaseName, key: string) {
    return findReceipt(this.db, base, key)
  }
  async execute(base: BaseName, operation: LabOperation): Promise<LabReceipt> {
    const stored = this.find(base, operation.key)
    if (stored) return stored
    const slot = this.slot(base, operation.key)
    const running = this.pending.get(slot)
    if (running) return running
    const work = this.apply(base, operation)
    this.pending.set(slot, work)
    try {
      return await work
    } finally {
      this.pending.delete(slot)
    }
  }
  close() {
    this.closed = true
    this.db.close()
  }

  private slot(base: BaseName, name: string) {
    return `${base}:${this.installation(base).generation}:${name}`
  }
  private write(base: BaseName, key: string): Write {
    return { db: this.db, base, key, time: this.clock().toISOString() }
  }
  private async apply(base: BaseName, operation: LabOperation): Promise<LabReceipt> {
    if (operation.kind === 'cancel-sale') return this.cancel(base, operation)
    const write = this.write(base, operation.key)
    if (operation.kind === 'create-sale') return createSale(write, operation)
    if (operation.kind === 'edit-note') return editNote(write, operation)
    return sendReceipt(write, operation)
  }
  private async cancel(base: BaseName, operation: Cancel): Promise<LabReceipt> {
    const { version, generation } = this.installation(base)
    const sale = needSale(this.db, base, operation.sale)
    const payment = this.slot(base, sale.payment)
    const first = this.reserved.get(payment)
    if (first) {
      await first
      this.assertSame(base, generation)
      const text = 'A venda já estava em cancelamento. Há uma única solicitação de estorno.'
      return acknowledge(this.write(base, operation.key), sale.id, text)
    }
    if (sale.state === 'cancelled' || this.reader(base).refunds(sale.payment).length > 0)
      return acknowledge(this.write(base, operation.key), sale.id, 'A venda já estava cancelada.')
    const work = this.confirm(base, operation, generation)
    if (version !== unreserved) this.reserved.set(payment, work)
    try {
      return await work
    } finally {
      this.reserved.delete(payment)
    }
  }
  private async confirm(base: BaseName, operation: Cancel, generation: number) {
    await wait(this.latency)
    this.assertSame(base, generation)
    return applyCancel(this.write(base, operation.key), operation.sale)
  }
  private assertSame(base: BaseName, generation: number) {
    if (this.closed) throw new Error('The laboratory was closed during the operation')
    if (this.installation(base).generation !== generation)
      throw new Error('The base was installed again during the operation')
  }
}

/** Open the synthetic laboratory kept in `folder`. It answers in process, without any port. */
export function openLaboratory(folder: string, options: LaboratoryOptions = {}): Laboratory {
  return new MarketLab(folder, options)
}
