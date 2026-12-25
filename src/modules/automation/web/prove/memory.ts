import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { isRecord } from '../../../../contracts/record.js'
import { digest } from '../../../../core/shared/hash.js'
import { RESULTS } from '../files.js'
import type { Plan } from '../plan.js'
import { fingerprints } from './fingerprint.js'
import type { CaseProof, Reason } from './verdict.js'

const FILE = 'provas-por-caso.json'

/** What the last proof of one case showed. Without `proof`, no sabotage reached the case. */
export interface Evidence {
  hash: string
  proof?: CaseProof
}

/** Judged over the whole suite: another test may accuse the same field. */
const NEEDS_ALL = new Set(['critico-sem-deteccao', 'critico-sem-prova'])

/** Reasons that the cases that ran can sustain alone. */
export const ownReasons = (reasons: Reason[]) =>
  reasons.filter(({ codigo }) => !NEEDS_ALL.has(codigo))

/** The risk and a declared defect change how a case is measured. Notes in the plan do not. */
export function caseHashes(suite: string, plan: Plan) {
  const defective = new Set(plan.defeitos.flatMap(({ casos }) => casos))
  const prints = fingerprints(suite)
  return new Map(
    plan.casos.map(({ id, risco }) => [
      id,
      digest(JSON.stringify([prints.get(id), risco, defective.has(id)])),
    ]),
  )
}

const isEvidence = (value: unknown): value is Evidence =>
  isRecord(value) &&
  typeof value.hash === 'string' &&
  (value.proof === undefined || (isRecord(value.proof) && Array.isArray(value.proof.attacks)))

function readAll(suite: string) {
  const file = join(suite, RESULTS, FILE)
  const value: unknown = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
  const entries = isRecord(value) ? Object.entries(value) : []
  return new Map(entries.flatMap(([id, item]) => (isEvidence(item) ? [[id, item] as const] : [])))
}

/** Evidence that still holds: neither the test nor what it uses changed. */
export function recall(suite: string, hashes: Map<string, string>) {
  return new Map([...readAll(suite)].filter(([id, { hash }]) => hash === hashes.get(id)))
}

/** Keep the evidence of the healthy cases of a run and forget the others. */
export function remember(
  suite: string,
  hashes: Map<string, string>,
  run: { ids: string[]; proofs: CaseProof[]; reasons: Reason[] },
) {
  // A run that broke as a whole says nothing about any case.
  if (run.reasons.some(({ casos }) => !casos.length)) return
  const failed = new Set(ownReasons(run.reasons).flatMap(({ casos }) => casos))
  const proofs = new Map(run.proofs.map((proof) => [proof.id, proof]))
  const all = readAll(suite)
  for (const id of run.ids) {
    const hash = hashes.get(id)
    const proof = proofs.get(id)
    if (failed.has(id) || !hash) all.delete(id)
    else all.set(id, { hash, ...(proof && { proof: withoutPayload(proof) }) })
  }
  mkdirSync(join(suite, RESULTS), { recursive: true })
  const text = JSON.stringify(Object.fromEntries(all), null, 1) + '\n'
  writeFileSync(join(suite, RESULTS, FILE), text)
}

/** The recorded answers of the server are not needed to judge and could be large. */
function withoutPayload(proof: CaseProof): CaseProof {
  const attacks = proof.attacks.map(({ sabotage: { name, endpoint, essential }, outcome }) => ({
    sabotage: { name, endpoint, essential },
    outcome,
  }))
  return { ...proof, attacks }
}
