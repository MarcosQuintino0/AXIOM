/*
 * What the authorized sources say about one attempt. The person reads it on the page, and the
 * agents receive only the names and counts that `signals.ts` selects.
 */

/** One place of a source, with the line and the revision from which it was read. */
export interface Excerpt {
  source: string
  line: number
  version: 'base' | 'head' | 'workspace'
  text: string
}

export interface SourceChange {
  source: string
  repository: string
  layer: 'frontend' | 'backend' | 'unknown'
  status: 'added' | 'changed' | 'removed'
  /** Lines seen in the difference, which has a limit of its own. */
  added: number
  removed: number
  /** Names declared near the changed lines. */
  symbols: string[]
  evidence: Excerpt[]
}

/** One connection between two sources, such as a route and the page that calls it. */
export interface Connection {
  from: string
  /** Words in Portuguese between both names, such as `é chamado por`. */
  link: string
  to: string
}

export interface SourceReach {
  /** Changed file from which the path starts. */
  change: string
  target: string
  kind: 'file' | 'document' | 'test'
  /** An indirect path goes through another file, document or test. */
  reach: 'direct' | 'indirect'
  via: Connection[]
  evidence: Excerpt[]
}

/** A hypothesis raised by the difference. It never changes the result of the attempt. */
export interface SourceRisk {
  title: string
  priority: 'high' | 'medium' | 'low'
  change: string
  affected: string[]
  evidence: Excerpt[]
}

/** A rule of the ticket and the lines of the sources that name it. */
export interface RuleMention {
  id: string
  title: string
  state: 'approved' | 'divergent'
  mentions: Excerpt[]
}

/** What could not be read, in a sentence for the person. */
export interface SourceGap {
  code: string
  text: string
  source?: string
}

export interface ImpactDossier {
  attempt: string
  ticketNumber: string
  version: string
  captured: string
  /** `no-version` means that no source was authorized for the version of the attempt. */
  state: 'ready' | 'no-version' | 'unavailable'
  origin: {
    /** Empty when the profile was refused. */
    title: string
    authorization: string
    /** Always shown: what this source is and what it is not. */
    notice: string
    /** SHA-256 of the profile. Empty when it was refused. */
    profile: string
  }
  repositories: { name: string; path: string; base: string; head: string }[]
  /** Content read from the authorized folder. The hash is of the text after the redaction. */
  files: { source: string; kind: 'file' | 'document' | 'test'; sha256: string }[]
  changes: SourceChange[]
  reaches: SourceReach[]
  risks: SourceRisk[]
  rules: RuleMention[]
  gaps: SourceGap[]
  limits: string[]
}

/** A kept dossier, or the notice that its file changed and will not be used. */
export type ImpactReading = { state: 'kept'; dossier: ImpactDossier } | { state: 'damaged' }
