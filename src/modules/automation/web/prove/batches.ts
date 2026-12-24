import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { classify, isApplication, type Outcome } from './classify.js'
import { readRecords } from './recording.js'
import { runTests } from './runner.js'
import type { Sabotage } from './sabotage.js'

export interface Attack {
  sabotage: Sabotage
  outcome: Outcome
}

export interface BatchOptions {
  suite: string
  folder: string
  workers: number
  timeout: number
}

/** Run the named cases once, each with its own payload, or none for the control batch. */
async function runBatch(options: BatchOptions, name: string, plan: Map<string, Sabotage | null>) {
  const folder = join(options.folder, name)
  const file = join(options.folder, name + '.json')
  const payloads = [...plan].flatMap(([id, item]) => (item ? [[id, item.payload]] : []))
  writeFileSync(file, JSON.stringify(Object.fromEntries(payloads)))
  const round = await runTests({
    suite: options.suite,
    folder,
    workers: options.workers,
    ids: [...plan.keys()],
    env: {
      QA_PROVA_PLANO: file,
      QA_PROVA_REGISTRO: join(folder, 'registro'),
      QA_PROVA_PRAZO_MS: String(options.timeout),
    },
  })
  return { round, applications: readRecords(join(folder, 'registro'), isApplication) }
}

/**
 * Batch i applies the i-th sabotage of every test that still has one. A control batch without
 * sabotage runs first: a test that fails there, under the same short deadline, proves nothing.
 */
export async function attack(options: BatchOptions, queues: Map<string, Sabotage[]>) {
  const results = new Map<string, Attack[]>([...queues.keys()].map((id) => [id, []]))
  const waiting = [...queues].filter(([, queue]) => queue.length)
  const none: string[] = []
  if (!waiting.length) return { results, control: none }
  const control = await runBatch(options, 'controle', new Map(waiting.map(([id]) => [id, null])))
  const unreliable = waiting.map(([id]) => id).filter((id) => !control.round.tests.get(id)?.passed)
  const depth = Math.max(...waiting.map(([, queue]) => queue.length))
  for (let index = 0; index < depth; index++) {
    const plan = new Map(
      waiting.flatMap(([id, queue]) => {
        const item = queue[index]
        return item && !unreliable.includes(id) ? [[id, item] as const] : []
      }),
    )
    if (!plan.size) continue
    const batch = await runBatch(options, 'lote-' + index, plan)
    for (const [id, sabotage] of plan)
      results.get(id)?.push({
        sabotage: sabotage,
        outcome: classify(batch.round.tests.get(id), batch.applications.get(id)),
      })
  }
  return { results, control: unreliable }
}
