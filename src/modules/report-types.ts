import type { RunRecord } from '../contracts/planning.js'

/** Stable subset of report.json consumed during independent review and retesting. */
export interface ReportSnapshot {
  id: string
  environment: string
  version: string
  findings: RecordedFinding[]
  runs: RunRecord[]
}

export interface RecordedFinding {
  id: string
  title: string
  steps: string
  source: string
  expected: string
  observed: string
  impact: string
  run: string
  replay?: string
}
