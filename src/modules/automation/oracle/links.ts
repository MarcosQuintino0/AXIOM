import { comparisonFindings, type PinnedComparison } from './comparison-links.js'
import type { Assertion, ReviewedExecution } from './documents.js'
import { type Evidence, readEvidence } from './evidence.js'
import type { Execution } from './execution.js'
import { executedFindings } from './file-links.js'
import type { Subject } from './load.js'
import type { Pins } from './pins.js'
import { type Finding, finding } from './reasons.js'

interface Approved {
  assertion: Assertion
  execution: ReviewedExecution
}

/** State which links the seal fixes, and what stays unproven when one is missing. */
export function linkStatus(pins: Pins | undefined, stage: 'review' | 'gate') {
  const state = (present: unknown) => {
    if (!present) return 'not-linked' as const
    return stage === 'gate' ? ('linked' as const) : ('pinned' as const)
  }
  const limits = [
    ...(pins?.files ? [] : ['Reviewed files are not linked to the executed files.']),
    ...(pins?.comparisons ? [] : ['Mandatory comparisons are not linked to the captures.']),
    ...(pins?.captures ? [] : ['Capture reports are not fixed by the seal.']),
  ]
  return {
    files: state(pins?.files),
    comparisons: state(pins?.comparisons),
    captures: state(pins?.captures),
    limits,
  }
}

function pinnedComparisons(pins: Pins, approved: readonly Approved[]) {
  const findings: Finding[] = []
  const pinned: PinnedComparison[] = []
  for (const pin of pins.comparisons ?? []) {
    const found = approved.find((item) => item.assertion.id === pin.assertion)
    if (found) pinned.push({ pin, ...found })
    else findings.push(finding('pinned-assertion-unreviewed', { assertion: pin.assertion }))
  }
  return { findings, pinned }
}

function captureDrift(pins: Pins, captures: Evidence['captures']) {
  if (!pins.captures) return []
  const key = (path: string, hash: string) => JSON.stringify([path, hash])
  const pinned = new Set(pins.captures.map((item) => key(item.path, item.sha256)))
  const given = new Set(captures.map((item) => key(item.path, item.hash)))
  const drift = [
    ...captures.filter((item) => !pinned.has(key(item.path, item.hash))),
    ...pins.captures.filter((item) => !given.has(key(item.path, item.sha256))),
  ]
  return [...new Set(drift.map((item) => item.path))].map((file) =>
    finding('capture-pin-mismatch', { file }),
  )
}

/** Evidence that the request names must be required by some pin, or it would look checked. */
function unpinned(pins: Pins | undefined, { request }: Subject) {
  const extra = [
    ...(pins?.files ? [] : request.executedFiles),
    ...(pins?.comparisons || pins?.captures ? [] : request.captures),
  ]
  return extra.map((file) => finding('evidence-not-pinned', { file }))
}

function caseSpecs({ manifest }: Subject) {
  const specs = new Map<string, string[]>()
  for (const { case: caseId, spec } of manifest.assertions)
    specs.set(caseId, [...new Set([...(specs.get(caseId) ?? []), spec])])
  return specs
}

/** Check the sealed pins against the evidence of the mandatory runs. */
export async function judgeLinks(
  root: string,
  { subject, pins }: { subject: Subject; pins: Pins | undefined },
  { approved, executions }: { approved: readonly Approved[]; executions: readonly Execution[] },
) {
  const findings: Finding[] = unpinned(pins, subject)
  if (!pins) return findings
  const evidence = await readEvidence(root, subject.request)
  if (pins.files) {
    const suiteFiles = pins.files.filter((item) => item.role !== 'rule')
    const check = {
      pins: new Map(suiteFiles.map((item) => [item.path, item])),
      manifests: evidence.manifests,
      specs: caseSpecs(subject),
    }
    findings.push(...executedFindings(executions, check))
  }
  if (pins.comparisons || pins.captures) {
    const { pinned, findings: unknown } = pinnedComparisons(pins, approved)
    findings.push(...unknown, ...comparisonFindings(executions, pinned, evidence.captures))
    findings.push(...captureDrift(pins, evidence.captures))
  }
  return findings
}
