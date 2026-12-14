import type { RecordedFinding } from '../report-types.js'

export type Illustration = 'button' | 'field' | 'row' | 'read' | 'api'
export type GuideSeverity = 'alta' | 'média' | 'baixa' | 'crítica'
export type GuideChannel = 'Tela e API' | 'Tela' | 'API' | 'Observação técnica'

/** Optional annotation associated with a recorded observation. */
export interface GuideStep {
  title: string
  instruction: string
  expected: string
  kind: Illustration
  at?: number | undefined
  screen?: string | undefined
  target?: string | undefined
  fields: [string, string][]
}

/** Metadata from the sealed database observation, without the recorded rows. */
export type GuideDatabase =
  | { status: 'not-linked' | 'not-authorized' }
  | {
      status: 'found' | 'empty'
      run: string
      step: number
      at: string | undefined
      table: string
      columns: string[]
      filters: string[]
      limit: number
      count: number
      hasMore: boolean
      idColumn: string | undefined
      ids: string[]
    }

/** Normalized guide embedded in the report. */
export interface ReproductionGuide {
  channel: GuideChannel
  severity: GuideSeverity | undefined
  rule: string | undefined
  setup: string | undefined
  control: string | undefined
  database: GuideDatabase
  steps: GuideStep[] | undefined
}

/** Fields required to display the finding and its captured guide. */
export type GuideFinding = Pick<
  RecordedFinding,
  'id' | 'title' | 'steps' | 'expected' | 'observed' | 'impact' | 'run' | 'source'
> & {
  replay?: string | undefined
  alternative: string
  state: string
  guide: ReproductionGuide
}

/** Report metadata shown in the guide header and evidence section. */
export interface GuideReport {
  id: string
  version: string
  closed: string
  limitations: readonly string[]
}
