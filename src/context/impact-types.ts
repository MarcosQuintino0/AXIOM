import type {
  Confidence,
  FileChange,
  FileKind,
  SourceLine,
  SourceSignal,
  SourceVersion,
} from './evidence-types.js'
export type NodeKind = FileKind | 'symbol' | 'endpoint' | 'table'
export type EdgeKind =
  | 'tested-by'
  | 'imported-by'
  | 'declares-symbol'
  | 'declares-endpoint'
  | 'endpoint-tested-by'
  | 'endpoint-consumed-by'
  | 'endpoint-documented-by'
  | 'declares-table'
  | 'writes-table'
  | 'table-written-by'
  | 'table-read-by'

export interface NodeProperties {
  label: string
  source?: string
  repository?: string | undefined
}

export interface ImpactNode extends NodeProperties {
  id: string
  kind: NodeKind
}

export interface ImpactEvidence {
  source: string
  line: number
  version: SourceVersion
  text: string
  startLine?: number
  endLine?: number
}

export interface ImpactEdge {
  id: string
  from: string
  to: string
  kind: EdgeKind
  confidence: Confidence
  evidence: ImpactEvidence[]
}

export interface ImpactFile {
  id: string | undefined
  source: string
  kind: FileKind
  repository: string | undefined
  repositoryPath: string
}

export type SnapshotLine = SourceLine & { version: SourceVersion; edited: boolean }

export interface Snapshot {
  file: ImpactFile
  lines: SnapshotLine[]
  version: SourceVersion
}

export interface ImpactPath {
  change: string
  target: string
  edges: string[]
  confidence: Confidence
  coverage?: 'unknown'
}

export interface Coverage {
  status: 'unknown'
  tests: string[]
}

export type EvidenceKey = (kind: string, ...parts: unknown[]) => string
export type SignalsByFile = Map<string | undefined, (SourceSignal & { evidence: ImpactEvidence })[]>
export type ImpactChange = Pick<FileChange, 'source' | 'repository' | 'status' | 'layer'> & {
  lineCounts: { addedObserved: number; removedObserved: number }
  evidence: ImpactEvidence[]
  id: string
  nodeId: string | undefined
  repositoryPath: string | undefined
  commits: { base: string | undefined; head: string | undefined }
}
export type ImpactChangeWithCoverage = ImpactChange & { coverage: Coverage; symbols: string[] }
