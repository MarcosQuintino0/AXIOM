/*
 * Contracts of the evidence of Mercado Demo. A proof belongs to one execution that the engine
 * really made. Nothing here is written by an agent.
 */
import type { BaseName, LabOperation, Outcome, Refund, Sale } from '../missions/model.js'

/** Identity of one execution, the same that names the result of the mission. */
export interface ProofRun {
  attempt: string
  caseId: string
  role: 'executor' | 'reviewer'
  /** 1 is the first execution. A later round uses new data. */
  round: number
}

/** Records of one sale, read back from the laboratory. */
export interface SaleState extends Omit<Sale, 'installments'> {
  /** Value of each installment in cents, in order. */
  installments: number[]
  refunds: Pick<Refund, 'id' | 'cents' | 'time'>[]
  movements: { id: string; cents: number; time: string }[]
  history: { time: string; text: string }[]
  receipts: { id: string; time: string }[]
}

/** One request that the page of the product made to its local API. Only allowed fields. */
export interface ProofExchange {
  method: string
  path: string
  status: number
  ms: number
  request: Record<string, string>
  response: Record<string, string>
}

export interface ProofStep {
  /** Starts at 1. */
  index: number
  /** Sentence for the person, such as `Cancelar a venda V-104, 2 pedidos ao mesmo tempo`. */
  label: string
  kind: LabOperation['kind'] | 'search' | 'period' | 'view'
  /** Writes sent at the same time. Zero for a reading. */
  requests: number
  /** `recovered` had already happened before a restart, so it was read and never sent again. */
  origin: 'performed' | 'recovered' | 'read'
  /** A real click of the page of the product did it. */
  shown: boolean
  started: string
  ended: string
  /** Approximate moment in the video. Absent without a video. */
  videoMs?: number
  /** Sales before and after, read from the laboratory. A sale that did not exist is absent. */
  before: SaleState[]
  after: SaleState[]
  exchanges: ProofExchange[]
}

/** Whether the bytes may be read now. */
export type MediaState = 'available' | 'expired' | 'removed' | 'damaged'

export interface ProofMedia {
  /** 32 hexadecimal digits. It is the only name that a request may use. */
  id: string
  kind: 'video' | 'screenshot' | 'trace'
  mime: 'video/webm' | 'image/png' | 'application/json'
  label: string
  bytes: number
  sha256: string
  /** Zero when it is not an image or video. */
  width: number
  height: number
  /** Step that it shows. Zero for the whole execution. */
  step: number
  state: MediaState
}

/** Something that a person wrote about a proof. It never changes the proof. */
export interface ProofNote {
  time: string
  text: string
}

export interface Proof extends ProofRun {
  id: string
  ticketNumber: string
  version: string
  base: BaseName
  generation: number
  title: string
  /** Such as `Executor 1`. */
  agent: string
  /**
   * `complete` supports the result of the mission. `interrupted` is the part recorded before a
   * restart: it did happen, and the complete proof tells how the execution ended.
   */
  state: 'complete' | 'interrupted'
  /** Result of the engine. An interrupted execution proves nothing. */
  status: Outcome
  subject: string
  expected: string
  observed: string
  /** What it does not prove. Empty when there is nothing to add. */
  caution: string
  /** SHA-256 of the evidence, equal to `CaseResult.digest`. Empty when interrupted. */
  evidenceDigest: string
  started: string
  ended: string
  /** When the media stops being available with the current settings. */
  expires: string
  /** Data created before the action that is tested. */
  preparation: string[]
  steps: ProofStep[]
  media: ProofMedia[]
  /** Everything that is missing, in simple Portuguese. Show it, never hide it. */
  gaps: string[]
  /** Earlier failed proof that this one reproduced with other data. Empty otherwise. */
  reproduces: string
  notes: ProofNote[]
}

/** Preferences of the person. Data protection is not here because it cannot be turned off. */
export interface ProofSettings {
  /** Keep PNG screenshots. */
  images: boolean
  video: boolean
  /** Keep the media of cases that passed. */
  keepPassed: boolean
  /** Keep the requests and answers of the local API. */
  apiLog: boolean
  /** Record images and video of the repetition of a failure, which the engine already makes. */
  recordReproduction: boolean
  retentionDays: number
  /** Limit of the media of this product. */
  limitMegabytes: number
}

export const defaultSettings: Readonly<ProofSettings> = {
  images: true,
  video: true,
  keepPassed: true,
  apiLog: true,
  recordReproduction: true,
  retentionDays: 30,
  limitMegabytes: 1024,
}
/** Accepted values, both included. */
export const settingLimits = {
  retentionDays: [1, 365],
  limitMegabytes: [50, 10_240],
} as const

export interface ProofUsage {
  bytes: number
  limitBytes: number
  /** Media available now. */
  files: number
}

/** Answer of a request for bytes. A refusal always says why. */
export type OpenedMedia =
  | { state: 'available'; media: ProofMedia; body: Buffer }
  | { state: Exclude<MediaState, 'available'> | 'missing'; reason: string }

/** Private areas for what is derived from the proofs. */
export type ProofArea = 'impact' | 'deliveries'
