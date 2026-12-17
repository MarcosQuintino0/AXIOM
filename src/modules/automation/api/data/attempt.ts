import { createHash } from 'node:crypto'

interface AttemptSource {
  delivery: string
  testRevision: string
  caseId: string
  /** The exact serialized [run, repeat, retry] tuple used in the reviewed map scope. */
  run: string
}

/** Bind a journal entry to the deployment and exact runner attempt before creating any data. */
export function dataAttemptKey({ delivery, testRevision, caseId, run }: AttemptSource) {
  const components = [delivery, testRevision, caseId, run]
  if (!components.every((part) => typeof part === 'string' && part.trim()))
    throw new Error('Missing data attempt identity')
  return 'attempt-' + createHash('sha256').update(JSON.stringify(components)).digest('hex')
}
