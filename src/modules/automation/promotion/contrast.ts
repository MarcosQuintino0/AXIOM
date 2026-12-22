import type { ProductInput } from '../../../contracts/product-map.js'
import { inspectReviewedLinks } from '../link.js'
import type { ProofKind } from '../planned-scope.js'
import type { parseScope } from '../review.js'
import { readOptional } from './inputs.js'

type Scope = ReturnType<typeof parseScope>
type Requirement = Scope['required'][number]
type Inspection = Awaited<ReturnType<typeof inspectReviewedLinks>>
type Proof = Inspection['accepted'][number]['proof']

// The kind comes from the recalculated comparison, never from a declaration.
function observedKind(proof: Proof): ProofKind | undefined {
  const { stage } = proof.effect.subject
  if (stage === 'api') return 'response'
  if (stage === 'ui') return 'screen'
  return stage === 'persistence' && proof.readback ? 'persistence' : undefined
}

function attemptKey(binding: string, testRevision: string, run: string) {
  return JSON.stringify([binding, testRevision, run])
}

/** Recompute the reviewed contrasts of a scope and index what each mandatory attempt proved. */
export async function freshContrasts(
  root: string,
  input: ProductInput,
  scope: Scope,
  usable: boolean,
) {
  const { review, controlToken } = scope
  const path = usable ? review : undefined
  const inspection = path
    ? await readOptional(() => inspectReviewedLinks(root, path, input, controlToken))
    : undefined
  const accepted = inspection?.accepted ?? []
  const kinds = new Map(
    accepted.flatMap(({ proof, origins }) =>
      origins.map(
        ({ binding, testRevision, run }) =>
          [attemptKey(binding, testRevision, run), observedKind(proof)] as const,
      ),
    ),
  )
  const mandatory = new Set(
    scope.required.flatMap((row) =>
      row.runs.map((run) => attemptKey(row.binding, row.testRevision, run)),
    ),
  )
  const observed = (row: Requirement) =>
    row.runs.map((run) => kinds.get(attemptKey(row.binding, row.testRevision, run)))
  const origins = accepted.flatMap((link) => link.origins)
  return {
    reviewAbsent: path !== undefined && inspection === undefined,
    imported: inspection?.imported ?? [],
    refused: inspection?.refused ?? [],
    origins,
    outside: origins.filter(
      ({ binding, testRevision, run }) => !mandatory.has(attemptKey(binding, testRevision, run)),
    ),
    covers: (row: Requirement) =>
      row.runs.every((run) => kinds.has(attemptKey(row.binding, row.testRevision, run))),
    observed,
  }
}

/** Evidence recalculated for this assessment, indexed by mandatory attempt. */
export type Contrasts = Awaited<ReturnType<typeof freshContrasts>>
