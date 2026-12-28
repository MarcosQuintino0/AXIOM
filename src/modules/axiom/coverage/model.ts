/** Shapes of the coverage map. One map belongs to one product and one version of it. */
import type { Layer } from '../../../contracts/product-map.js'
import { digest } from '../../../core/shared/hash.js'

export type { Layer }

/** What the person may let AXIOM read when the map starts. */
export const sourceGroups = ['frontend', 'documents', 'contract', 'tickets'] as const
export type SourceGroup = (typeof sourceGroups)[number]

/** Kinds of change that can be announced. */
export const watchGroups = ['rules', 'code', 'tests'] as const
export type WatchGroup = (typeof watchGroups)[number]

/** A screen of the frontend or one operation of the API. */
export interface Area {
  id: string
  layer: Layer
  module: string
  name: string
  /** What tells this area apart, such as its address. */
  detail: string
  /** Address in the product. Empty for the area that holds rules without a screen. */
  path: string
  method?: string
  /** Source that revealed the area. */
  file: string
  /** The sources no longer show it, but it still has cases. */
  gone?: boolean
}

export type RuleOrigin = 'document' | 'contract' | 'knowledge' | 'ticket' | 'code' | 'person'

/** A sentence that supports a case, always with its place in the source. */
export interface Rule {
  id: string
  /** Stable name when the text itself can change, such as one field of the contract. */
  key?: string
  text: string
  /** Source file, or the name of the record. */
  file: string
  title: string
  line: number
  section: string
  origin: RuleOrigin
}

/** One check. A question has no expected result, because no source confirms it. */
export interface Case {
  id: string
  area: string
  rule?: string
  state: 'defined' | 'question'
  /** What makes this case different from the others of the same rule. */
  kind: string
  title: string
  why: string
  steps: string[]
  expected: string
  input: string
  /** What is still not known. */
  missing: string
  next: string
  /** What the sources say that the product does. It never becomes the expected result. */
  observed: string
  risk: 'high' | 'medium' | 'low'
  origin: 'derived' | 'agent' | 'person'
  /** Test files that checked the previous rule. They lose credit until they change. */
  outdated?: Record<string, string>
}

/** A test that a person tied to a case, or that an agent suggested. */
interface TestLink {
  case: string
  file: string
  title: string
  status: 'reviewed' | 'suggested' | 'rejected'
}

/** A test declared in the repository of automation. */
export interface KnownTest {
  file: string
  path: string
  title: string
  line: number
  digest: string
  /** Skipped tests check nothing. */
  skipped: boolean
  /** Files without a recognized comparison cannot prove a case. */
  compares: boolean
}

export interface FileMark {
  digest: string
  group: WatchGroup
  title: string
}

export interface Decision {
  id: string
  /** Rule and proposed text, so that a refused proposal is not raised again. */
  key: string
  rule: string
  kind: 'changed' | 'removed'
  current: string
  proposal: string
  file: string
  line: number
  /** Cases that the new text would give, when it is accepted. */
  cases: Case[]
  /** What the agent wrote about it. */
  finding: string
  status: 'pending' | 'kept' | 'accepted'
  created: string
  decided?: string
}

export interface Entry {
  at: string
  title: string
  summary: string
  impact: string
  /** Who did it: the deterministic reading, an agent or the person. */
  by: string
  decisions: string[]
}

interface Update {
  started: string
  client: 'claude' | 'codex'
  step: number
  status: 'running' | 'failed' | 'cancelled' | 'interrupted' | 'done'
  problem: string
  sources: string[]
}

export interface PhotoBox {
  label: string
  /** Left, top, width and height in the picture, from 0 to 1. */
  box: [number, number, number, number]
}
export interface Photo {
  id: string
  at: string
  path: string
  width: number
  height: number
  boxes: PhotoBox[]
  /** Digest of the frontend code when the picture was taken. */
  code: string
}

export interface AutomationRequest {
  /** Frozen at creation. Older local records may have only the case ids. */
  text?: string
  id: string
  created: string
  cases: string[]
}

/** Everything known about one version of one product. */
export interface CoverageMap {
  schema: 1
  version: string
  created: string
  read: string
  picked: SourceGroup[]
  areas: Area[]
  rules: Rule[]
  cases: Case[]
  /** Tests of the last reading. */
  tests: KnownTest[]
  links: TestLink[]
  files: Record<string, FileMark>
  /** Sources already analysed by an agent, with the digest it saw. */
  analysed: Record<string, string>
  gaps: string[]
  plan: string[]
  later: string[]
  asked: string[]
  requests: AutomationRequest[]
  decisions: Decision[]
  history: Entry[]
  photos: Record<string, Photo>
  /** Address typed by the person for a screen whose address has a variable part. */
  paths: Record<string, string>
  update?: Update
}

export const unplacedModule = 'Sem módulo'

/** Short stable identifier of a set of parts. */
export const idOf = (prefix: string, ...parts: string[]) =>
  `${prefix}-${digest(JSON.stringify(parts)).slice(0, 10)}`

/** Mark that a test writes in its title to say which case it checks. */
export const markerOf = (id: string) => `[AX-${id.replace(/^c-/, '')}]`

/** Comparable form of a text: no accents, case or repeated spaces. */
export const fold = (text: string) =>
  text
    .normalize('NFD')
    .replaceAll(/\p{Mn}/gu, '')
    .toLowerCase()
    .replaceAll(/\s+/g, ' ')
    .trim()

/** An empty map, before any source is read. */
export function emptyMap(version: string, picked: SourceGroup[], now: string): CoverageMap {
  return {
    schema: 1,
    version,
    created: now,
    read: now,
    picked,
    areas: [],
    rules: [],
    cases: [],
    tests: [],
    links: [],
    files: {},
    analysed: {},
    gaps: [],
    plan: [],
    later: [],
    asked: [],
    requests: [],
    decisions: [],
    history: [],
    photos: {},
    paths: {},
  }
}

/** Decision about the rule of a case that still waits for the person. */
export const pendingOf = (map: CoverageMap, item: Case) =>
  map.decisions.find((entry) => entry.status === 'pending' && entry.rule === item.rule)
