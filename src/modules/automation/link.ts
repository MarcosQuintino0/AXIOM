import type { Observation, ProductInput } from '../../contracts/product-map.js'
import { hasErrorCode, requireThat as check } from '../../core/shared/assertions.js'
import { sameDelivery } from '../product-map/engine/delivery.js'
import { readMapJson, sourceRoots } from '../product-map/files.js'
import { resolveProductCatalog } from '../product-map/index.js'
import {
  choice,
  entries,
  fields,
  label,
  parseCatalog,
  parseDelivery,
  runLabel,
} from '../product-map/validation.js'
import { collectContrast } from './collect.js'
import { deliveryIdentity } from './delivery.js'
import { evaluateTrace, observationsFor } from './diagnostics/evidence.js'
import type { Checkpoint, Trace } from './diagnostics/types.js'
import { strictJson } from './json.js'

export { deliveryIdentity } from './delivery.js'

type CollectedContrast = Awaited<ReturnType<typeof collectContrast>>
type Contrast = CollectedContrast['proof']

interface LinkOptions {
  controlToken?: string | undefined
  recordInconclusive?: boolean
}

function review(value: unknown) {
  const raw = fields(value, 'binding project plan side evidenceHash reviewer approved counterpart')
  check(raw.counterpart, 'Missing deployment identity in counterpart')
  check(raw.approved, 'Missing approved terms for reviewed contrast')
  const approved = fields(raw.approved, 'rule assertion subject expected readback entity')
  return {
    approved,
    counterpart: parseDelivery(raw.counterpart),
    binding: label(raw.binding),
    project: label(raw.project),
    plan: label(raw.plan, 512),
    side: choice(raw.side, ['baseline', 'contrast']),
    evidenceHash: label(raw.evidenceHash),
    reviewer: label(raw.reviewer),
  }
}

type Review = ReturnType<typeof review>

function aligned(label: string, checks: Record<string, boolean>) {
  const failed = Object.keys(checks).filter((k) => !checks[k])
  check(!failed.length, label + ' mismatch: ' + failed.join(', '))
}

function validateDeliveries(input: ProductInput, proof: Contrast, link: Review) {
  const other = proof[link.side === 'baseline' ? 'contrast' : 'baseline']
  const { delivery } = input
  const { counterpart } = link
  aligned('Complete deployment identities for ' + link.binding, {
    'delivery.token': proof[link.side].delivery === deliveryIdentity(delivery).token,
    'counterpart.token': other.delivery === deliveryIdentity(counterpart).token,
    'counterpart.organization': delivery.organization === counterpart.organization,
    'counterpart.product': delivery.product === counterpart.product,
    'counterpart.profile': delivery.profile === counterpart.profile,
    'counterpart.environment': delivery.environment === counterpart.environment,
  })
}

function validateScope(
  input: ProductInput,
  proof: Contrast,
  link: Review,
  recordInconclusive: boolean,
) {
  validateDeliveries(input, proof, link)
  const { scope } = proof[link.side]
  const delivery = input.delivery
  check(
    !proof.pairs.some((pair) => 'reason' in pair && pair.reason === 'reversed-control'),
    'Refused reversed-control for ' + link.binding,
  )
  const pending = recordInconclusive && proof.verdict === 'inconclusive'
  check(
    proof.verdict === 'demonstrated' || pending,
    'Expected a demonstrated contrast for ' + link.binding,
  )
  check(
    proof.evidenceHash === link.evidenceHash,
    'Review the exact evidence hash (evidenceHash) for ' + link.binding,
  )
  aligned('Contrast for ' + link.binding, {
    product: delivery.product === scope.product,
    organization: delivery.organization === scope.organization,
    environment: delivery.environment === scope.environment,
    project: scope.project === link.project,
    profile:
      proof.layer === 'backend'
        ? scope.profile === 'api'
        : ['cypress', 'playwright'].includes(scope.profile),
  })
  for (const side of [proof.baseline, proof.contrast]) {
    check(
      pending || !side.pendingTraceIndexes.length,
      'Resolve pending attempts for ' + link.binding,
    )
    check(!side.unstableCases.length, 'Resolve unstable cases for ' + link.binding)
  }
  return pending
}

function reviewedCriterion(input: ProductInput, proof: Contrast) {
  const criterion = input.criteria.find((item) => item.id === proof.criterion)
  check(criterion, 'Missing criterion ' + proof.criterion)
  aligned('Criterion ' + criterion.id, {
    layer: criterion.layer === proof.layer,
    mode: criterion.mode === 'automated',
    authority: criterion.authority === 'approved',
    reviewer: Boolean(criterion.reviewer),
    revision: criterion.revision === proof.reference.revision,
    source: criterion.source === proof.reference.source,
  })
  return criterion
}

function validateBinding(input: ProductInput, proof: Contrast, link: Review) {
  const criterion = reviewedCriterion(input, proof)
  const binding = input.bindings.find((item) => item.id === link.binding)
  check(binding, 'Missing binding ' + link.binding)
  check(binding.assertion, 'Missing assertion for binding ' + link.binding)
  aligned('Reviewed binding ' + link.binding, {
    status: binding.status === 'reviewed',
    reviewer: binding.reviewer === link.reviewer,
    kind: binding.kind === 'automated',
    sessionStep: binding.sessionStep === undefined,
    test: binding.test === proof.id,
    criterion: binding.criterion === criterion.id,
    revision: binding.revision === criterion.revision,
    testRevision: binding.testRevision === proof[link.side].scope.testRevision,
  })
  validateApproval(link, proof, criterion.expected, binding.assertion)
}

function reviewedReadback(value: unknown, proof: Contrast) {
  if (!proof.readback || value === undefined) return !proof.readback && value === undefined
  const approved = fields(value, 'resource initial')
  return (
    approved.resource === proof.readback.resource && approved.initial === proof.readback.initial
  )
}

function reviewedEntity(value: unknown, proof: Contrast) {
  if (!proof.entity || value === undefined) return !proof.entity && value === undefined
  const approved = fields(value, 'field value')
  return approved.field === proof.entity.field && approved.value === proof.entity.value
}

function validateApproval(link: Review, proof: Contrast, rule: string, assertion: string) {
  const { subject, expected } = proof.effect
  const { approved } = link
  aligned('Review the exact rule for ' + link.binding, {
    'approved.rule': approved.rule === rule,
    'approved.assertion': approved.assertion === assertion,
    'approved.subject':
      approved.subject === (proof.layer === 'backend' ? subject.field : subject.target),
    'approved.expected': approved.expected === expected,
    'approved.readback': reviewedReadback(approved.readback, proof),
    'approved.entity': reviewedEntity(approved.entity, proof),
  })
}

function validatePendingSide(side: Contrast['baseline'], pairs: number, binding: string) {
  check(
    side.verdict === 'complete' &&
      side.expectedAttempts === pairs &&
      side.expectedAttempts === side.attempts.length &&
      side.attempts.every(
        ({ state, terminal }) => state === 'matched' && terminal.kind !== 'skipped',
      ),
    'Expected complete, reconciled and paired attempts for ' + binding,
  )
}

function validateTraceSide(trace: Trace, effect: Checkpoint, side: Review['side']) {
  const interrupted = trace.terminal.kind === 'interrupted'
  const expectedTerminal = side === 'baseline' ? 'passed' : 'failed'
  check(interrupted || trace.terminal.kind === expectedTerminal, 'Unexpected terminal on ' + side)
  const evidence = evaluateTrace(trace)
  check(evidence, 'Invalid evidence on ' + side)
  const [value, duplicate] = observationsFor(evidence, effect.subject)
  if (!value) {
    check(interrupted, 'Missing declared effect on ' + side)
    return
  }
  check(
    !duplicate && (value.value === effect.expected) === (side === 'baseline'),
    'Unexpected declared effect on ' + side,
  )
  const comparisons = evidence.comparisons.filter(
    ({ actual }) => actual.sequence === value.sequence,
  )
  check(interrupted || comparisons.length > 0, 'Missing declared comparison on ' + side)
  check(
    comparisons.every(
      ({ comparison }) =>
        comparison.expected.kind === 'literal' && comparison.expected.value === effect.expected,
    ),
    'Unexpected declared comparison on ' + side,
  )
}

function interruptedAttempts({ proof, data }: CollectedContrast, link: Review) {
  for (const side of [proof.baseline, proof.contrast])
    validatePendingSide(side, proof.pairs.length, link.binding)
  const traceIndexes = new Set<number>()
  for (const pair of proof.pairs) {
    if (pair.verdict === 'demonstrated') continue
    const baseline = data.baseline.traces[pair.baselineTraceIndex]
    const contrast = data.contrast.traces[pair.contrastTraceIndex]
    check(
      baseline &&
        contrast &&
        (baseline.terminal.kind === 'interrupted' || contrast.terminal.kind === 'interrupted'),
      'Only interrupted comparisons may be recorded as inconclusive for ' + link.binding,
    )
    validateTraceSide(baseline, data.effect, 'baseline')
    validateTraceSide(contrast, data.effect, 'contrast')
    traceIndexes.add(link.side === 'baseline' ? pair.baselineTraceIndex : pair.contrastTraceIndex)
  }
  check(traceIndexes.size, 'Expected an interrupted comparison for ' + link.binding)
  return traceIndexes
}

function observations(
  input: ProductInput,
  collected: CollectedContrast,
  link: Review,
  recordInconclusive: boolean,
): Observation[] {
  const { proof } = collected
  const pending = validateScope(input, proof, link, recordInconclusive)
  validateBinding(input, proof, link)
  const interrupted = pending ? interruptedAttempts(collected, link) : undefined
  const { attempts, scope } = proof[link.side]
  return attempts.map(({ attempt, terminal, state, traceIndex }) => {
    const observation = {
      binding: link.binding,
      testRevision: scope.testRevision,
      delivery: input.delivery,
      run: runLabel(JSON.stringify([attempt.run, attempt.repeat, attempt.retry])),
    }
    if (interrupted?.has(traceIndex))
      return { ...observation, checked: false, outcome: 'inconclusive' }
    check(
      state === 'matched' && (terminal.kind === 'passed' || terminal.kind === 'failed'),
      'Only reconciled comparisons may be linked',
    )
    return { ...observation, checked: true, outcome: terminal.kind }
  })
}

/** Return a new map input with reviewed, bound comparisons and the original import instructions. */
export async function linkCommand(root: string, args: string[]) {
  const recordInconclusive = args[0] === '--record-inconclusive'
  const paths = recordInconclusive ? args.slice(1) : args
  return (await readReviewedCatalog(root, paths, { recordInconclusive })).result
}

/** Keep the resolved input with its own reviewed observations for a fresh release decision. */
export function reviewedCatalog(root: string, args: string[], controlToken?: string) {
  return readReviewedCatalog(root, args, { controlToken })
}

async function readReviewedCatalog(root: string, args: string[], options: LinkOptions) {
  const [path, reviewPath, ...grants] = args
  check(
    path && reviewPath,
    'Expected automation link [--record-inconclusive] CATALOG.json REVIEW.json [alias=directory ...]',
  )
  const raw = fields(
    await readMapJson(root, path, strictJson),
    'schema delivery criteria bindings observations knowledge sessions inventory',
  )
  const current = await resolveProductCatalog(root, raw, sourceRoots(grants))
  check(
    !current.duplicateCount &&
      !current.withheld &&
      !current.changes.length &&
      !current.scope.unavailable &&
      !current.scope.partial,
    'Resolve the incomplete catalog before linking',
  )
  const { imported, origins } = await reviewedObservations(root, reviewPath, current.input, options)
  const catalog = parseCatalog(raw)
  const combined = [...catalog.observations, ...imported]
  const result = { ...raw, observations: combined }
  check(parseCatalog(result).observations.length === combined.length, 'Repeated reviewed attempt')
  const input = parseCatalog({
    ...current.input,
    observations: [...current.input.observations, ...imported],
  })
  check(
    input.observations.length === current.input.observations.length + imported.length,
    'Repeated session attempt',
  )
  return { result, resolved: { ...current, input }, imported, origins }
}

async function readReviewPlan(root: string, reviewPath: string, input: ProductInput) {
  const plan = fields(await readMapJson(root, reviewPath, strictJson), 'schema delivery links')
  const current = plan.schema === 1 && sameDelivery(parseDelivery(plan.delivery), input.delivery)
  return { schema: plan.schema, current, links: plan.links }
}

function parseLinks(value: unknown) {
  const links = entries(value, review, 250)
  check(links.length > 0, 'Expected at least one reviewed contrast')
  return links
}

async function importLink(root: string, link: Review, input: ProductInput, options: LinkOptions) {
  const collected = await collectContrast(root, link.plan)
  if (options.controlToken !== undefined)
    check(
      collected.proof.baseline.delivery === options.controlToken,
      'Unexpected baseline controlToken for ' + link.binding,
    )
  const rows = observations(input, collected, link, options.recordInconclusive ?? false)
  const batch = collected.proof[link.side]
  const origins = rows.map(({ binding, testRevision, run }, index) => {
    const current = batch.attempts[index]
    check(current, 'Missing comparison source')
    return {
      binding,
      testRevision,
      run,
      caseId: current.attempt.caseId,
      project: batch.scope.project,
    }
  })
  return { proof: collected.proof, rows, origins }
}

async function reviewedObservations(
  root: string,
  reviewPath: string,
  input: ProductInput,
  options: LinkOptions,
) {
  const plan = await readReviewPlan(root, reviewPath, input)
  check(plan.current, 'Review belongs to another delivery')
  const imported: Observation[] = []
  const origins: Awaited<ReturnType<typeof importLink>>['origins'] = []
  for (const link of parseLinks(plan.links)) {
    const result = await importLink(root, link, input, options)
    origins.push(...result.origins)
    imported.push(...result.rows)
  }
  return { imported, origins }
}

function refusalDetail(error: unknown) {
  if (!(error instanceof Error)) throw error
  if (hasErrorCode(error, 'ENOENT')) return 'Missing evidence file'
  // File system messages carry absolute paths, which would make the output machine specific.
  return 'code' in error ? 'Unreadable evidence file' : error.message
}

function requireNewAttempts(input: ProductInput, added: Observation[]) {
  const combined = [...input.observations, ...added]
  check(
    parseCatalog({ ...input, observations: combined }).observations.length === combined.length,
    'Repeated reviewed attempt',
  )
}

/**
 * Evaluate each reviewed contrast on its own, so one refused link does not hide the others. A
 * malformed review index still throws; refused evidence is returned with its binding and cause.
 */
export async function inspectReviewedLinks(
  root: string,
  reviewPath: string,
  input: ProductInput,
  controlToken?: string,
) {
  const plan = await readReviewPlan(root, reviewPath, input)
  check(plan.schema === 1, 'Expected review schema 1')
  const accepted: Awaited<ReturnType<typeof importLink>>[] = []
  const refused: { binding: string; detail: string }[] = []
  const imported: Observation[] = []
  for (const link of parseLinks(plan.links)) {
    try {
      check(plan.current, 'Review belongs to another delivery')
      const result = await importLink(root, link, input, { controlToken })
      requireNewAttempts(input, [...imported, ...result.rows])
      imported.push(...result.rows)
      accepted.push(result)
    } catch (error) {
      refused.push({ binding: link.binding, detail: refusalDetail(error) })
    }
  }
  return { accepted, refused, imported }
}
