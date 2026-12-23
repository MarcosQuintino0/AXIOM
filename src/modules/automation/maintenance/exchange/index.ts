import { draftDecisions } from './decisions.js'
import { buildMaterial } from './material.js'
import type { ExchangeContext, ExchangeReport } from './model.js'
import { outdatedRecords } from './outdated.js'
import { buildProposals } from './proposals.js'
import { suggestRegressions } from './regressions.js'
import { loadExchange } from './request.js'
import { previousRecords } from './tag.js'

type Outcome = Pick<
  ExchangeReport,
  'material' | 'pending' | 'outdated' | 'decisions' | 'regressions'
>

function statusOf({ material, pending, outdated, decisions, regressions }: Outcome) {
  if (material.status === 'blocked') return 'blocked'
  const open =
    material.status === 'preview-required' ||
    pending.length > 0 ||
    outdated.length > 0 ||
    decisions.length > 0 ||
    regressions.some(({ action }) => action !== 'keep-protection')
  return open ? 'review' : 'up-to-date'
}

function identityOf({ view }: ExchangeContext): ExchangeReport['identity'] {
  const { organization, product, version, asOf, revision } = view
  return { organization, product, version, asOf, collectionRevision: revision }
}

/** Relate the assessed suite to the collection in both directions, without writing to either. */
function reportExchange(context: ExchangeContext): ExchangeReport {
  const { request, run } = context
  const previous = previousRecords(context)
  const { proposals, pending } = buildProposals(context, previous)
  const outcome = {
    pending,
    material: buildMaterial(context, proposals),
    outdated: outdatedRecords(context, previous, proposals),
    decisions: draftDecisions(context, previous),
    regressions: suggestRegressions(context, previous),
  }
  return {
    schema: 1,
    kind: 'automation-exchange',
    status: statusOf(outcome),
    acceptance: 'not-granted',
    applied: false,
    identity: identityOf(context),
    evidence: {
      id: run.id,
      delivery: run.batch.delivery,
      testRevision: run.batch.scope.testRevision,
    },
    responsible: request.responsible,
    reviewer: request.reviewer,
    criteria: [...context.criteria.values()],
    proposals,
    ...outcome,
  }
}

/** Run `automation maintenance exchange REQUEST.json`. It only reads files under the QA root. */
export async function exchangeCommand(root: string, path: string): Promise<ExchangeReport> {
  return reportExchange(await loadExchange(root, path))
}
