import { compareBaseline } from './baseline.js'
import { parseManifest, parseReviews, type Rule } from './documents.js'
import { assertionReasons, type Context } from './evaluate.js'
import { diskFindings } from './file-links.js'
import { linkStatus } from './links.js'
import { fileHash, loadSubject, readHashed, type Subject } from './load.js'
import { type Code, disposition, type Finding, finding, REASONS } from './reasons.js'
import { canonical, sha256 } from './values.js'

const LIMITS = [
  'Only declared data is compared; prose and test code are not interpreted.',
  'Names are not authenticated; the seal only proves integrity since sealing.',
  'The author declares "observed"; only a gate compares it with the capture.',
  'Files missing from "files" are not covered by the review digest.',
]

async function readRoles(root: string, subject: Subject) {
  const { request } = subject
  const reviews = await readHashed(root, request.reviews)
  const baseline = request.baseline ? await readHashed(root, request.baseline) : undefined
  const sealed = [subject.authorityHash, reviews.hash, baseline?.hash ?? null]
  return {
    reviews: parseReviews(reviews.value),
    baseline: baseline && parseManifest(baseline.value),
    seal: 'qo1-' + sha256(canonical(sealed)),
  }
}

async function staleSources(root: string, rules: Rule[]) {
  const stale = new Set<Rule>()
  for (const rule of rules) {
    const { path, sha256: hash } = rule.source
    if (path && (await fileHash(root, path)) !== hash) stale.add(rule)
  }
  return stale
}

/** Seal of the authority, review and baseline bytes, for the operator to keep. */
export async function sealRequest(root: string, requestPath: string) {
  const subject = await loadSubject(root, requestPath)
  const { seal, baseline } = await readRoles(root, subject)
  const covers = ['authority', 'reviews', ...(baseline ? ['baseline'] : [])]
  return { schema: 1, seal, covers }
}

function unasserted({ rules, manifest }: Subject) {
  const asserted = new Set(
    manifest.assertions
      .filter((item) => item.purpose === 'acceptance')
      .map((item) => JSON.stringify([item.rule.id, item.rule.revision, item.expectation])),
  )
  return rules
    .filter((rule) => rule.status === 'approved')
    .flatMap((rule) =>
      rule.expectations
        .filter((item) => !asserted.has(JSON.stringify([rule.id, rule.revision, item.id])))
        .map((item) => finding('unasserted-expectation', { rule: rule.id, expectation: item.id })),
    )
}

function orphans({ subject, reviews }: Context) {
  const ids = new Set(subject.manifest.assertions.map((item) => item.id))
  return reviews.reviews
    .filter((item) => !ids.has(item.assertion))
    .map((item) => finding('orphan-review', { assertion: item.assertion }))
}

function judge(context: Context, changes: Map<string, Code>) {
  const findings: Finding[] = []
  const assertions = context.subject.manifest.assertions.map((item) => {
    const change = changes.get(item.id)
    const codes = [...assertionReasons(context, item), ...(change ? [change] : [])]
    for (const code of codes) {
      const [, severity] = REASONS[code]
      const relaxedOnly =
        code === 'expected-from-observation' && item.purpose === 'characterization'
      if (severity)
        findings.push({
          ...finding(code, { assertion: item.id, rule: item.rule.id }),
          ...(relaxedOnly && { severity: 'review' as const }),
        })
    }
    const { id, criterion } = item
    return { id, criterion, case: item.case, disposition: disposition(codes), reasons: codes }
  })
  return { assertions, findings }
}

function summarize(assertions: ReturnType<typeof judge>['assertions']) {
  const count = (name: string) => assertions.filter((item) => item.disposition === name).length
  return {
    total: assertions.length,
    accepted: count('accepted'),
    clarify: count('clarify'),
    investigate: count('investigate'),
    characterization: count('characterization'),
    rejected: count('rejected'),
  }
}

function verificationOf(seal: string | undefined, actual: string) {
  if (seal === undefined) return 'unsealed'
  return seal === actual ? 'sealed' : 'seal-mismatch'
}

function conclude(
  judged: ReturnType<typeof judge>,
  verification: ReturnType<typeof verificationOf>,
) {
  const { assertions, findings } = judged
  const summary = summarize(assertions)
  const blocked = findings.some((item) => item.severity === 'blocker')
  const passed =
    !blocked &&
    verification === 'sealed' &&
    summary.accepted > 0 &&
    summary.accepted + summary.characterization === summary.total &&
    !findings.some((item) => item.code === 'missing-initial-review')
  const open = blocked || summary.rejected > 0 ? 'blocked' : 'review'
  return {
    schema: 1,
    status: passed ? 'passed' : open,
    passed,
    verification,
    summary,
    assertions,
    findings,
    limits: LIMITS,
  }
}

/** Judge a request and keep the parsed inputs that a gate links to its executions. */
export async function assessRequest(root: string, requestPath: string, seal?: string) {
  const subject = await loadSubject(root, requestPath)
  const roles = await readRoles(root, subject)
  const context = {
    subject,
    reviews: roles.reviews,
    staleSources: await staleSources(root, subject.rules),
  }
  const changes = compareBaseline(context, roles.baseline)
  const judged = judge(context, changes.codes)
  const verification = verificationOf(seal, roles.seal)
  judged.findings.push(...changes.findings, ...unasserted(subject), ...orphans(context))
  if (verification === 'seal-mismatch') judged.findings.push(finding('seal-mismatch'))
  const { pins } = roles.reviews
  if (pins?.files) {
    const { project } = subject.inventory.selection
    judged.findings.push(...(await diskFindings(root, project, pins.files)))
  }
  const report = { ...conclude(judged, verification), link: linkStatus(pins, 'review') }
  return { report, context }
}

/** Judge every expected value against the authority, the reviews and the preserved baseline. */
export async function checkRequest(root: string, requestPath: string, seal?: string) {
  return (await assessRequest(root, requestPath, seal)).report
}
