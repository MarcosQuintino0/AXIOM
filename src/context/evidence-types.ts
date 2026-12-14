export type MissionMode = 'ticket' | 'explore'
export type FileKind = 'file' | 'document' | 'test'
export type SourceVersion = 'base' | 'head' | 'workspace'
export type Confidence = 'observed' | 'inferred'

export interface EvidenceGap {
  code: string
  source?: string
  line?: number
  version?: SourceVersion
}

export interface RepositorySpec {
  path?: unknown
  name?: unknown
  base?: unknown
  head?: unknown
}

export interface RepositoryEvidence {
  repository: string
  path: string
  base: string
  head: string
}

export interface PatchHunk {
  oldStart: number
  newStart: number
  text: string
}

export interface FileChange {
  repository: string
  source: string
  layer: 'frontend' | 'backend' | 'unknown'
  status: string
  hunks: PatchHunk[]
}

export interface TicketInput {
  id?: unknown
  title?: unknown
  description?: unknown
  acceptanceCriteria?: unknown
  zohoItemId?: unknown
}

export interface TicketEvidence {
  id: string
  title: string
  description?: string
  acceptanceCriteria: string[]
}

export interface MissionSources {
  mode?: unknown
  prompt?: unknown
  ticket?: TicketInput
  repositories?: readonly RepositorySpec[]
  documents?: readonly unknown[]
  sources?: readonly unknown[]
}

export interface SourceLine {
  line: number
  text: string
  version?: SourceVersion
  edited?: boolean
}

export type SignalDefinition =
  | { type: 'import'; role: 'import' }
  | { type: 'symbol'; role: 'declaration' }
  | { type: 'endpoint'; role: 'consumer' | 'provider' | 'document' }
  | { type: 'table'; role: 'read' | 'write' | 'schema' }

export type SourceSignal = SignalDefinition &
  SourceLine & {
    value: string
    verb?: string | undefined
    startLine?: number
    endLine?: number
  }

export type Relevance = (value: string) => number
export interface IndexStats {
  indexed: number
  reused: number
  persisted?: boolean
}
