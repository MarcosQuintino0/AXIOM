import type { ChamadaDaTela } from '../../../../contracts/screen-measure.js'
import type { TraceEvent } from './hot.js'
import type { Report } from './metrics.js'
import type { NetRequest } from './netlog.js'
import type { ShiftCause } from './shifts.js'
import type { SourceMapArtifact } from './sources.js'

/** A hint about where the time goes. It is a lead for a person, not a finding. */
export interface Lead {
  /** Estimated milliseconds it could save, only used to order the list. */
  impact: number
  text: string
}

export interface ImageArtifact {
  src: string
  displayedWidth: number
  displayedHeight: number
  naturalDimensions?: { width: number; height: number } | undefined
}

export interface CauseInput {
  report: Report
  requests: readonly NetRequest[]
  calls: readonly ChamadaDaTela[]
  maps: readonly SourceMapArtifact[]
  images: readonly ImageArtifact[]
  /** Download speed of the profile, to turn bytes into time. */
  kbps: number
  /** CPU samples of the profiled visit. */
  profile?: readonly TraceEvent[] | undefined
  /** Content inserted above what moved. */
  shifts?: readonly ShiftCause[] | undefined
}

/** Bytes written as whole kilobytes. */
export const kb = (bytes: number) => `${Math.round(bytes / 1024)} KB`

/** Last part of the address, which is how a person finds a published file. */
export function fileName(url: string): string {
  const path = URL.canParse(url) ? new URL(url).pathname : url
  return path.split('/').filter(Boolean).at(-1) ?? '/'
}
