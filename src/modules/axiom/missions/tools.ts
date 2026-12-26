import type { Recording } from '../proofs/recorder.js'
import type { CaseTools, LabOperation, LabReceipt, LabRequest } from './model.js'
import { Interruption } from './store.js'
import { type Attempt, findAttempt, patchAttempt } from './store-attempts.js'
import { readReceipt } from './store-decode.js'
import { log, type Ports, sameEnvironment } from './worker-context.js'

/** The effect happened, but its answer never arrived. */
export class LostAnswer extends Interruption {}
/** A simultaneous step was only partly applied, so the case starts again with new data. */
export class Unsettled extends Interruption {
  constructor(readonly caseId: string) {
    super('Unsettled simultaneous step')
  }
}

/** Another version was installed on the base, so nothing else may be written to it. */
export class EnvironmentChanged extends Interruption {}

/** Refuse to touch a base that no longer is the one pinned by the attempt. */
function requireEnvironment(ports: Ports, { attempt }: Execution): void {
  if (!sameEnvironment(ports, attempt)) throw new EnvironmentChanged()
}

/** One execution of a case, which gives the operations their keys. */
export interface Execution {
  attempt: Attempt
  session: number
  caseId: string
  role: 'executor' | 'reviewer'
  /** Round, with the salt of a restarted case. */
  round: string
  loseAt: string | undefined
  /** Keeps the evidence of this execution. It applies each batch exactly once. */
  recording?: Pick<Recording, 'reader' | 'perform' | 'recover'> | undefined
}

interface Known {
  recorded: boolean
  receipt: LabReceipt | undefined
}

function keep(ports: Ports, execution: Execution, receipt: LabReceipt): void {
  ports.store.owned(execution.attempt.id, execution.session, () => {
    ports.store.run(
      "UPDATE actions SET state='done', receipt=? WHERE key=?",
      JSON.stringify(receipt),
      receipt.key,
    )
  })
}

/** What already happened with one operation, asking the laboratory when the journal is unsure. */
function recall(ports: Ports, execution: Execution, key: string): Known {
  const row = ports.store.get('SELECT state, receipt FROM actions WHERE key=?', key)
  if (!row) return { recorded: false, receipt: undefined }
  if (row.state === 'done') return { recorded: true, receipt: readReceipt(String(row.receipt)) }
  const found = ports.laboratory.find(execution.attempt.base, key)
  if (found) {
    keep(ports, execution, found)
    log(
      ports,
      execution.attempt,
      'Motor',
      'Operação localizada no laboratório. Não será reenviada.',
    )
  }
  return { recorded: true, receipt: found }
}

/** Write the intention before any effect. Returns whether the answer must be lost. */
function intend(
  ports: Ports,
  execution: Execution,
  operations: LabOperation[],
  rehearse: boolean,
): boolean {
  const { id } = execution.attempt
  return ports.store.owned(id, execution.session, () => {
    for (const operation of operations)
      ports.store.run(
        "INSERT OR IGNORE INTO actions VALUES(?,?,?,'pending','')",
        operation.key,
        id,
        JSON.stringify(operation),
      )
    const lose = rehearse && findAttempt(ports.store, id)?.lost === 0
    if (lose) patchAttempt(ports.store, id, { lost: 1 })
    return lose
  })
}

async function send(
  ports: Ports,
  execution: Execution,
  operations: LabOperation[],
  lose: boolean,
): Promise<LabReceipt[]> {
  const settled = await Promise.allSettled(
    operations.map(async (operation) =>
      ports.laboratory.execute(execution.attempt.base, operation),
    ),
  )
  const receipts = settled.flatMap((entry) => (entry.status === 'fulfilled' ? [entry.value] : []))
  if (!lose) for (const receipt of receipts) keep(ports, execution, receipt)
  const failed = settled.find((entry) => entry.status === 'rejected')
  if (failed) throw new Error('Laboratory refused the operation', { cause: failed.reason })
  if (lose) throw new LostAnswer()
  return receipts
}

async function act(
  ports: Ports,
  execution: Execution,
  step: string,
  requests: LabRequest[],
): Promise<LabReceipt[]> {
  const { attempt, caseId, role, round, recording } = execution
  requireEnvironment(ports, execution)
  const operations = requests.map((request, index): LabOperation => {
    const key = `${attempt.id}:${caseId}:${role}:${round}:${step}:${index}`
    return { ...request, key }
  })
  const known = operations.map((operation) => recall(ports, execution, operation.key))
  const receipts = known.flatMap((entry) => (entry.receipt ? [entry.receipt] : []))
  if (receipts.length === operations.length) {
    await recording?.recover(operations, receipts)
    return receipts
  }
  if (receipts.length > 0) throw new Unsettled(caseId)
  const fresh = known.every((entry) => !entry.recorded)
  const apply = async () => {
    // The page may take a while to call this. Nothing waits between this check and the writes.
    requireEnvironment(ports, execution)
    const lose = intend(ports, execution, operations, fresh && execution.loseAt === step)
    return send(ports, execution, operations, lose)
  }
  return recording ? recording.perform(operations, apply) : apply()
}

/** The tools of one execution. Every write is journaled before it reaches the laboratory. */
export function caseTools(ports: Ports, execution: Execution): CaseTools {
  return {
    lab: execution.recording?.reader ?? ports.laboratory.reader(execution.attempt.base),
    act: (step, requests) => act(ports, execution, step, requests),
  }
}
