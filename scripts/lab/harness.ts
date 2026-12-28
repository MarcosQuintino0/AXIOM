import { createHash } from 'node:crypto'

import { searchKnowledge } from '../../src/modules/knowledge/index.js'

interface Document {
  id: string
  title: string
  text: string
}

type Arm = 'A' | 'B' | 'C' | 'D'

/** An experiment on an already authorized, single-product snapshot. No disk or network access. */
export function experiment(arm: Arm, docs: Document[], ticket: string) {
  if (!['A', 'B', 'C', 'D'].includes(arm)) throw new Error('Unknown arm')
  if (new Set(docs.map((doc) => doc.id)).size !== docs.length) throw new Error('Duplicate document')
  const adaptive = arm === 'C' || arm === 'D'
  const lookup = arm === 'B' || arm === 'D'
  const items = docs.map(({ id, title, text }) => ({
    id,
    source: id,
    origin: id,
    line: 1,
    version: '1',
    stale: false,
    text: title + ' — ' + text,
    kind: 'document' as const,
    digest: createHash('sha256')
      .update(JSON.stringify([id, title, text]))
      .digest('hex'),
  }))
  const view = {
    organization: 'evaluation',
    product: 'snapshot',
    version: '1',
    revision: 1,
    asOf: '2026-12-27',
    items,
    conflicts: [],
    gaps: [],
  }
  function search(text: string, limit: number) {
    const result = searchKnowledge(view, { text, limit, maxChars: 6000, terminology: true })
    return result.hits.map(({ id, text }) => ({ id, text }))
  }
  let used = false
  return {
    initial: search(ticket, 2),
    lookup,
    batches: adaptive ? [2, 2] : [4],
    consult(query: string) {
      if (!lookup || used) throw new Error('Consultation unavailable')
      used = true
      return search(query, 3)
    },
  }
}
