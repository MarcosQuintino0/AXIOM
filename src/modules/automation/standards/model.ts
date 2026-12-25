import type { Profile } from '../project/input.js'

type Severity = 'blocker' | 'warning' | 'review'

export interface Location {
  file: string
  line?: number
  column?: number
}

export interface Finding extends Location {
  rule: string
  code: string
  severity: Severity
  message: string
}

export interface Selection {
  project: string
  profile: Profile
  specRoot: string
  explicitSpecRoot?: boolean
  generated: boolean
  /** Case IDs come from runner tags instead of the end of the title. */
  caseTags?: boolean
}

export interface Source extends Location {
  text: string
}

export interface TestCase {
  location: Location
  /** Spec that registers the case, when `location` points to a case data item. */
  spec?: string
  title: string
  id: string
  suite: string[]
}

/** Record a standards finding without copying the inspected source into the report. */
export function finding(detail: Omit<Finding, keyof Location>, location: Location): Finding {
  return { ...detail, ...location }
}
