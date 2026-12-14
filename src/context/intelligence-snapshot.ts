import { arrayOf, isRecord } from '../core/shared/assertions.js'

interface PersistedNode {
  id: string
  kind: string
  provenance: { kind: string; source?: string | undefined; expires?: string | undefined }
}

interface PersistedEdge {
  id: string
  kind: string
}

export interface PersistedGraph {
  nodes: PersistedNode[]
  edges: PersistedEdge[]
}

export interface PreviousRevision {
  revision: string
  graph: PersistedGraph
}

function isPersistedNode(value: unknown): value is PersistedNode {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.kind === 'string' &&
    isRecord(value.provenance) &&
    typeof value.provenance.kind === 'string' &&
    (value.provenance.source === undefined || typeof value.provenance.source === 'string') &&
    (value.provenance.expires === undefined || typeof value.provenance.expires === 'string')
  )
}

function isPersistedEdge(value: unknown): value is PersistedEdge {
  return isRecord(value) && typeof value.id === 'string' && typeof value.kind === 'string'
}

/** Decode the fields needed for comparison with the preceding revision. */
export function readKnowledgeGraph(value: unknown): PersistedGraph | null {
  if (
    !isRecord(value) ||
    !arrayOf(value.nodes, isPersistedNode) ||
    !arrayOf(value.edges, isPersistedEdge)
  )
    return null
  return { nodes: value.nodes, edges: value.edges }
}
