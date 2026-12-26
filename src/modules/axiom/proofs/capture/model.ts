import type { Browser } from 'playwright'

import type { BaseName, LabOperation, LabReader, Outcome } from '../../missions/model.js'

/** What one capture needs to know. Nothing here comes from a model or from a ticket text. */
export interface CaptureOptions {
  /** Private folder of this execution. It is created when missing and must be empty. */
  folder: string
  /** Reads of the base in which the case runs. */
  reader: LabReader
  version: string
  base: BaseName
  caseId: string
  role: 'executor' | 'reviewer'
  /** 1 is the first execution. */
  round: number
  /** `reproduction` marks a second real execution, on new data, after a failure. */
  purpose: 'check' | 'reproduction'
  /** Stops the recording. An operation that already started is never interrupted. */
  signal?: AbortSignal
  /** Record a video besides the screenshots. */
  video?: boolean
  /** Multiplies the reading pauses. Tests use a small number. */
  pace?: number
  /** Time for the whole capture, in milliseconds. Later steps run without the screen. */
  limitMs?: number
  /** Time for one action on the page, in milliseconds. */
  patienceMs?: number
  openBrowser?: () => Promise<Browser>
}

/** Records of one sale, read from the laboratory. Free text is masked when it looks private. */
export interface SaleRecords {
  sale: string
  payment: string
  state: 'paid' | 'cancelled'
  cents: number
  balance: number
  date: string
  installments: number[]
  note: string
  refunds: { id: string; cents: number; time: string }[]
  movements: { id: string; cents: number; time: string }[]
  history: { time: string; text: string }[]
  receipts: { id: string; time: string }[]
}

/** Only these fields of a request or answer are ever kept. */
export type ExchangeFields = Readonly<Record<string, string | number>>
/** One real HTTP request made by the page. */
export interface CaptureExchange {
  method: 'GET' | 'POST'
  path: string
  status: number
  started: string
  ms: number
  request: ExchangeFields
  response: ExchangeFields
}

export type StepKind = LabOperation['kind'] | 'search' | 'period' | 'review'
export interface CaptureStep {
  /** Starts at 1. */
  index: number
  kind: StepKind
  label: string
  /** The page did it and the answer was seen on the screen. */
  shown: boolean
  started: string
  ended: string
  /** Approximate position in the video. Absent without a video. */
  videoMs?: number
  exchanges: CaptureExchange[]
  before?: SaleRecords
  after?: SaleRecords
}

export type CaptureMoment = 'before' | 'answer' | 'after' | 'result'
export interface CaptureMedia {
  kind: 'video' | 'screenshot' | 'trace'
  /** Name inside the folder of the capture. */
  file: string
  mime: 'video/webm' | 'image/png' | 'application/json'
  bytes: number
  sha256: string
  width?: number
  height?: number
  /** Index of the step. Absent for the whole execution. */
  step?: number
  moment?: CaptureMoment
}

export interface CaptureReport {
  /** `recorded` means a video and every step on the screen. */
  status: 'recorded' | 'partial' | 'unavailable'
  /** What is missing and why, in words for a person. */
  gaps: string[]
  started: string
  ended: string
  viewport: { width: number; height: number }
  steps: CaptureStep[]
  media: CaptureMedia[]
}

/** Comparison already made by the scenario. The capture only shows it. */
export interface CaptureResult {
  expected: string
  observed: string
  status: Outcome
}

/** Reads that the scenario made and that the page can repeat, because they change nothing. */
export type Query = { kind: 'search'; text: string } | { kind: 'period'; from: string; to: string }
