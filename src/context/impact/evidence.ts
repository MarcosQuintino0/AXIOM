import { createHash } from 'node:crypto'

import type { SourceVersion } from '../evidence-types.js'
import type { EvidenceKey, ImpactEvidence } from '../impact-types.js'
import { safeLabel } from '../safety.js'

export const limits = {
  sources: 80,
  bytesPerSource: 256 * 1024,
  linesPerSource: 12_000,
  lineLength: 4000,
  signalsPerSnapshot: 120,
  nodes: 320,
  edges: 640,
  pathDepth: 8,
  pathsPerChange: 50,
}
/** Hash redacted normalized content to identify a source version. */
export const hash = (value: string) => createHash('sha256').update(value).digest('hex')
/** Derive stable identifiers in separate namespaces for graph entities. */
export const key: EvidenceKey = (kind, ...parts) =>
  `${kind}-${hash(JSON.stringify(parts)).slice(0, 20)}`
/** Preserve a bounded excerpt with line and revision coordinates. */
export const fact = (
  source: string,
  line: number,
  version: SourceVersion,
  text: string,
): ImpactEvidence => ({ source, line, version, text: safeLabel(text.trim(), 160) })
