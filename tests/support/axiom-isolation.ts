import assert from 'node:assert/strict'

import { isRecord } from '../../src/contracts/record.js'
import type { Missions } from '../../src/modules/axiom/missions/engine.js'
import type { BaseName, LabOperation, Laboratory } from '../../src/modules/axiom/missions/model.js'

/** Text that belongs to a sale of somebody else and must never be recorded. */
export const sentinel = 'SENTINELA-ALHEIA'

/** Check sizes against the opened files. Only those sizes are not business data. */
export function isolationRecord(record: unknown, sizes: ReadonlyMap<string, number>) {
  assert.ok(isRecord(record))
  assert.ok(Array.isArray(record.media))
  const media = record.media.map((entry: unknown) => {
    assert.ok(isRecord(entry))
    const { bytes, ...metadata } = entry
    if (typeof entry.sha256 !== 'string' || !sizes.has(entry.sha256)) return entry
    assert.equal(bytes, sizes.get(entry.sha256))
    return metadata
  })
  return JSON.stringify({ ...record, media })
}

/** Sales of another person in both bases, which the searches and periods of the tickets find. */
export async function plantOthers(lab: Laboratory): Promise<void> {
  for (const base of ['A', 'B'] as const)
    for (const [index, date] of ['2026-12-01', '2026-12-03', '2026-12-20'].entries()) {
      const key = `other-${base}-${index}`
      const sold = { kind: 'create-sale', key, cents: 98_765, installments: 1, date } as const
      const { sale } = await lab.execute(base, sold)
      const note = `loja sul e Loja Norte ${sentinel}`
      await lab.execute(base, { kind: 'edit-note', key: `${key}-note`, sale, note })
    }
}

/** Sales with a receipt of an attempt, asked to the laboratory by the key of each operation. */
export function salesOf(lab: Laboratory, sent: LabOperation[], desk: Missions, id: string) {
  const base: BaseName | undefined = desk.attempt(id)?.base
  assert.ok(base)
  const own = sent.filter((operation) => operation.key.startsWith(`${id}:`))
  return new Set(own.flatMap(({ key }) => lab.find(base, key)?.sale ?? []))
}

/** Fail when a recorded text has the sentinel, its value or the number of a sale of others. */
export function assertOnly(owned: ReadonlySet<string>, text: string, where: string): void {
  assert.ok(owned.size > 0)
  assert.equal(text.includes(sentinel), false, `${where}: ${sentinel}`)
  assert.doesNotMatch(text, /\b98765\b|987,65/, where)
  const others = [...text.matchAll(/\bV-\d+/g)].map(([sale]) => sale).filter((id) => !owned.has(id))
  assert.deepEqual([...new Set(others)], [], where)
}
