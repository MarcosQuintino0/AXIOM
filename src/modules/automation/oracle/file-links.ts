import type { Evidence } from './evidence.js'
import type { Execution } from './execution.js'
import { fileHash } from './load.js'
import type { FilePin } from './pins.js'
import { type Finding, finding } from './reasons.js'

/** Compare each pinned file with what is on disk now. */
export async function diskFindings(root: string, project: string, pins: readonly FilePin[]) {
  const findings: Finding[] = []
  for (const { path, sha256, role } of pins) {
    const actual = await fileHash(role === 'rule' ? root : project, path)
    if (!actual) findings.push(finding('reviewed-file-unavailable', { file: path }))
    else if (actual !== sha256) findings.push(finding('reviewed-file-changed', { file: path }))
  }
  return findings
}

/** Whether evidence of one run belongs to this execution. Unknown identity never matches. */
export function sameRun(
  execution: Execution,
  evidence: { project: string; testRevision: string; delivery: string; run: string },
) {
  return (
    evidence.project === execution.project &&
    evidence.testRevision === execution.testRevision &&
    evidence.delivery === execution.delivery &&
    evidence.run === execution.attempt?.run
  )
}

export interface FileCheck {
  pins: ReadonlyMap<string, FilePin>
  manifests: Evidence['manifests']
  /** Specs that the manifest declares for each executed case. */
  specs: ReadonlyMap<string, readonly string[]>
}

function listFindings(list: Evidence['manifests'][number], { pins }: FileCheck, run: string) {
  const findings: Finding[] = []
  if (!list.complete) findings.push(finding('files-incomplete', { run }))
  for (const { path, sha256 } of list.files) {
    const pin = pins.get(path)
    if (!pin) findings.push(finding('unreviewed-file-executed', { run, file: path }))
    else if (pin.sha256 !== sha256)
      findings.push(finding('executed-file-differs', { run, file: path }))
  }
  return findings
}

function runFindings(execution: Execution, check: FileCheck) {
  const { run, caseId } = execution
  const [list, second] = check.manifests.filter((item) => sameRun(execution, item))
  if (!list) return [finding('files-missing', { run, case: caseId })]
  if (second) return [finding('files-duplicated', { run, case: caseId })]
  const loaded = new Set(list.files.map((item) => item.path))
  const absent = (check.specs.get(caseId) ?? []).filter((spec) => !loaded.has(spec))
  return [
    ...listFindings(list, check, run),
    ...absent.map((file) => finding('reviewed-file-not-executed', { run, case: caseId, file })),
  ]
}

/** Every mandatory run must have loaded exactly reviewed files, and reviewed code must run. */
export function executedFindings(executions: readonly Execution[], check: FileCheck) {
  const findings = executions.flatMap((item) => runFindings(item, check))
  const used = check.manifests.filter((list) => executions.some((item) => sameRun(item, list)))
  const loaded = new Set(used.flatMap((list) => list.files.map((item) => item.path)))
  for (const { path, role } of check.pins.values())
    if (['spec', 'helper', 'config'].includes(role) && !loaded.has(path))
      findings.push(finding('reviewed-file-not-executed', { file: path }))
  for (const list of check.manifests)
    if (!used.includes(list)) findings.push(finding('evidence-foreign', { file: list.path }))
  return findings
}
