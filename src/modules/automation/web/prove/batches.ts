import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { classify, isApplication, type Outcome } from './classify.js'
import { readRecords } from './recording.js'
import { runTests, type TestResult } from './runner.js'
import { type Sabotage, sabotageKey } from './sabotage.js'

export interface Attack {
  sabotage: Pick<Sabotage, 'name' | 'endpoint' | 'essential'>
  outcome: Outcome
}

export interface BatchOptions {
  suite: string
  folder: string
  workers: number
  timeout: number
  /** Most sabotages that one test receives. */
  limit: number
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

/** What is still worth trying on one test, and what has already been learned. */
interface Subject {
  id: string
  critical: boolean
  waiting: Sabotage[]
  attacks: Attack[]
}

const wasAccused = ({ attacks }: Subject) =>
  attacks.some(({ outcome }) => outcome.verdict === 'acusada')

/** Essential sabotages of a critical case that no test has accused yet. */
const unproven = ({ critical, waiting }: Subject, accused: Set<string>) =>
  critical ? waiting.filter((item) => item.essential && !accused.has(sabotageKey(item))) : []

/** One sabotage per test: any until the test accuses once, then only what nobody has proved. */
function nextBatch(subjects: Subject[], accused: Set<string>, limit: number) {
  const batch = new Map<string, Sabotage>()
  const planned = new Set<string>()
  for (const subject of subjects) {
    if (subject.attacks.length >= limit) continue
    const pending = unproven(subject, accused)
    const fresh = pending.find((item) => !planned.has(sabotageKey(item)))
    const chosen = wasAccused(subject) ? fresh : (fresh ?? subject.waiting[0])
    if (!chosen) continue
    batch.set(subject.id, chosen)
    planned.add(sabotageKey(chosen))
    subject.waiting = subject.waiting.filter((item) => item !== chosen)
  }
  return batch
}

/** Run batches until every test has accused something and every essential sabotage is settled. */
async function attackAll(options: BatchOptions, subjects: Subject[], accused: Set<string>) {
  let batch = nextBatch(subjects, accused, options.limit)
  for (let index = 0; batch.size; index++) {
    const { round, applications } = await runBatch(options, 'lote-' + index, batch)
    for (const subject of subjects) {
      const sabotage = batch.get(subject.id)
      if (!sabotage) continue
      const outcome = classify(round.tests.get(subject.id), applications.get(subject.id))
      subject.attacks.push({ sabotage, outcome })
      if (outcome.verdict === 'acusada') accused.add(sabotageKey(sabotage))
    }
    batch = nextBatch(subjects, accused, options.limit)
  }
}

/**
 * Sabotage every test. A control batch without sabotage runs first: a test that fails there, under
 * the same short deadline, proves nothing. `known` holds what cases outside this run already accused.
 */
export async function attack(
  options: BatchOptions,
  queues: Map<string, Sabotage[]>,
  critical: Set<string>,
  known: Set<string>,
) {
  const reachable = [...queues].filter(([, queue]) => queue.length).map(([id]) => id)
  if (!reachable.length) return { proofs: [], control: new Map<string, TestResult | undefined>() }
  const control = await runBatch(options, 'controle', new Map(reachable.map((id) => [id, null])))
  const unreliable = new Map(
    reachable
      .map((id) => [id, control.round.tests.get(id)] as const)
      .filter(([, result]) => !result?.passed),
  )
  const subjects = reachable
    .filter((id) => !unreliable.has(id))
    .map((id): Subject => {
      return { id, critical: critical.has(id), waiting: queues.get(id) ?? [], attacks: [] }
    })
  const accused = new Set(known)
  await attackAll(options, subjects, accused)
  const proofs = subjects.map((subject) => ({
    id: subject.id,
    attacks: subject.attacks,
    omitted: unproven(subject, accused).map(({ name }) => name),
    relies: unproven(subject, new Set())
      .map(sabotageKey)
      .filter((key) => accused.has(key)),
  }))
  return { proofs, control: unreliable }
}
