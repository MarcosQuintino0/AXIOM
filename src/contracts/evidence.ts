/** Project evidence kept in the session after impact analysis. */
export interface AnalysisSnapshot {
  changes: { id: string; source: string; repository: string; status: string; layer: string }[]
  risks: {
    id: string
    title: string
    priority: string
    reason: string
    changes: string[]
    confidence: string
  }[]
  gaps: { code: string }[]
  provenance: { repositories: { repository: string; path: string; base: string; head: string }[] }
}

/** A ranked clue for an operation, without claiming a verified finding. */
export interface OperationLead {
  operation: string
  file: string
  line: number
  try: string
  definition?: { line: number; parameters?: number }
  other?: { file: string; line: number; try: string }
  testRef?: { file: string; line: number }
}

/** Persist the size and revision of a graph instead of its full contents. */
export interface IntelligenceSummary {
  nodes: number
  edges: number
  contradictions: number
  at: string
  version: string | null
  revision: string
  gaps: number
  risks?: number
  candidates?: number
  artifact?: string
  stale?: boolean
}
