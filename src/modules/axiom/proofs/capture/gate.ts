import { randomBytes } from 'node:crypto'

import type { LabOperation, LabReceipt } from '../../missions/model.js'
import type { ExchangeFields } from './model.js'
import { publicText } from './records.js'

/** Address of the product that receives an operation. */
export function pathOf(operation: LabOperation): string {
  if (operation.kind === 'create-sale') return '/api/vendas'
  const action = {
    'cancel-sale': 'cancelamento',
    'edit-note': 'observacao',
    'send-receipt': 'comprovante',
  }[operation.kind]
  return `/api/vendas/${operation.sale}/${action}`
}

/** What the form sends for an operation, with private text already masked. */
export function formOf(operation: LabOperation): ExchangeFields {
  if (operation.kind === 'create-sale') {
    const { cents, installments, date } = operation
    return { centavos: cents, parcelas: installments, data: date }
  }
  if (operation.kind === 'edit-note') return { observacao: publicText(operation.note) }
  return {}
}

const sameFields = (expected: ExchangeFields, received: ExchangeFields) => {
  const names = Object.keys(expected)
  return (
    names.length === Object.keys(received).length &&
    names.every((name) => expected[name] === received[name])
  )
}

/**
 * One recorded step of a scenario. The effect runs once: when every request of the page has
 * arrived, or when the page failed and the engine goes on without it.
 */
export class Batch {
  /** Sent back by the form. It is valid only while this step is open. */
  readonly ticket = randomBytes(24).toString('base64url')
  private readonly arrived = new Set<number>()
  private readonly begun = Promise.withResolvers<undefined>()
  private work: Promise<LabReceipt[]> | undefined

  constructor(
    readonly operations: readonly LabOperation[],
    private readonly send: () => Promise<LabReceipt[]>,
  ) {}

  /** Start the effect, or return the one that already started. */
  settle(): Promise<LabReceipt[]> {
    if (this.work) return this.work
    this.work = Promise.resolve().then(this.send)
    // Whoever waits for the effect gets the error. Without a waiter it must not end the process.
    this.work.catch(() => undefined)
    this.begun.resolve(undefined)
    return this.work
  }
  /** Whether a request is exactly one of the expected ones and did not arrive before. */
  accepts(index: number, path: string, fields: ExchangeFields): boolean {
    const operation = this.operations[index]
    if (!operation || this.arrived.has(index)) return false
    return pathOf(operation) === path && sameFields(formOf(operation), fields)
  }
  /** Hold a request until all have arrived, so that simultaneous operations stay simultaneous. */
  async arrive(index: number): Promise<LabReceipt> {
    this.arrived.add(index)
    if (this.arrived.size === this.operations.length) void this.settle()
    await this.begun.promise
    const receipts = await this.settle()
    const receipt = receipts.find((item) => item.key === this.operations[index]?.key)
    if (!receipt) throw new Error('The laboratory gave no receipt for this request')
    return receipt
  }
}
