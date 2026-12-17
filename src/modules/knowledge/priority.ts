import type { KnowledgeRecord } from '../../context/knowledge/index.js'
import type { Ranked } from './rank.js'

export type KnowledgeTask = 'plan' | 'investigate'

function priority(record: KnowledgeRecord, task: KnowledgeTask) {
  if (record.kind === 'rule' || record.kind === 'decision') return 3
  if (task === 'plan') return record.kind === 'document' || record.kind === 'test' ? 2 : 1
  return record.kind === 'evidence' || record.kind === 'code' ? 2 : 1
}

function relevance(row: Ranked) {
  return row.proof?.relation === 'referencedBy' && row.item.kind !== 'decision' ? 0 : 1
}

/** Keep indirect references discoverable without displacing stronger, direct citations. */
export function forTask(rows: Ranked[], task: KnowledgeTask) {
  return rows.sort(
    (a, b) =>
      relevance(b) - relevance(a) ||
      b.score - a.score ||
      priority(b.item, task) - priority(a.item, task),
  )
}
