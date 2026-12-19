// Disposable extension example. It is copied into synthetic roots by the tests and never shipped.

/** Delivery and attempt the operator authorized for this read. */
export interface ReceiptScope {
  product: string
  delivery: string
  attempt: string
}

/** Normalized receipt: state and proof reference only. Coverage is decided elsewhere. */
interface ReceiptRecord {
  state: 'passed' | 'failed'
  proof: string
}

/** Result of reading every receipt supplied for one authorized attempt. */
export interface ReceiptRead {
  records: ReceiptRecord[]
  gaps: string[]
}

function field(value: object, key: string): unknown {
  return Object.getOwnPropertyDescriptor(value, key)?.value
}

function parseReceipt(value: unknown, scope: ReceiptScope): ReceiptRecord {
  if (typeof value !== 'object' || value === null) throw new Error('Receipt must be an object')
  for (const key of ['product', 'delivery', 'attempt'] as const) {
    if (field(value, key) !== scope[key]) throw new Error('Receipt belongs to another ' + key)
  }
  const state = field(value, 'state')
  const proof = field(value, 'proof')
  if (state !== 'passed' && state !== 'failed') throw new Error('Unknown receipt state')
  if (typeof proof !== 'string' || proof === '') throw new Error('Receipt needs a proof reference')
  return { state, proof }
}

/** Validate synthetic receipts at the boundary; a missing receipt is a gap, a repeat is ignored. */
export function readReceipts(scope: ReceiptScope, payloads: readonly unknown[]): ReceiptRead {
  if (payloads.length === 0) return { records: [], gaps: ['receipt missing for ' + scope.attempt] }
  const records = new Map<string, ReceiptRecord>()
  for (const payload of payloads) {
    const record = parseReceipt(payload, scope)
    const known = records.get(record.proof)
    if (known && known.state !== record.state)
      throw new Error('Conflicting receipt ' + record.proof)
    records.set(record.proof, record)
  }
  return { records: [...records.values()], gaps: [] }
}
