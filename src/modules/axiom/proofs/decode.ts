/* Reading of stored proofs. The digest was already checked, and the shape is checked here. */
import { amount, flag, list, oneOf, record, text } from '../missions/store-decode.js'
import {
  defaultSettings,
  type Proof,
  type ProofExchange,
  type ProofMedia,
  type ProofSettings,
  type ProofStep,
  type SaleState,
} from './model.js'

/** A proof as written, before anything that changes with time. */
export type StoredProof = Omit<Proof, 'expires' | 'reproduces' | 'notes' | 'media'> & {
  media: Omit<ProofMedia, 'state'>[]
}

function sale(value: unknown): SaleState {
  const entry = record(value)
  const money = (item: unknown) => {
    const { id, cents, time } = record(item)
    return { id: text(id), cents: amount(cents), time: text(time) }
  }
  return {
    id: text(entry.id),
    payment: text(entry.payment),
    cents: amount(entry.cents),
    date: text(entry.date),
    note: text(entry.note),
    state: oneOf(entry.state, ['paid', 'cancelled']),
    installments: list(entry.installments, amount),
    refunds: list(entry.refunds, money),
    movements: list(entry.movements, money),
    history: list(entry.history, (item) => {
      const line = record(item)
      return { time: text(line.time), text: text(line.text) }
    }),
    receipts: list(entry.receipts, (item) => {
      const line = record(item)
      return { id: text(line.id), time: text(line.time) }
    }),
  }
}

const words = (value: unknown) =>
  Object.fromEntries(Object.entries(record(value)).map(([name, entry]) => [name, text(entry)]))

function exchange(value: unknown): ProofExchange {
  const entry = record(value)
  return {
    method: text(entry.method),
    path: text(entry.path),
    status: amount(entry.status),
    ms: amount(entry.ms),
    request: words(entry.request),
    response: words(entry.response),
  }
}

function step(value: unknown): ProofStep {
  const entry = record(value)
  return {
    index: amount(entry.index),
    label: text(entry.label),
    kind: oneOf(entry.kind, [
      'create-sale',
      'cancel-sale',
      'edit-note',
      'send-receipt',
      'search',
      'period',
      'view',
    ]),
    requests: amount(entry.requests),
    origin: oneOf(entry.origin, ['performed', 'recovered', 'read']),
    shown: flag(entry.shown),
    started: text(entry.started),
    ended: text(entry.ended),
    ...(entry.videoMs === undefined ? {} : { videoMs: amount(entry.videoMs) }),
    before: list(entry.before, sale),
    after: list(entry.after, sale),
    exchanges: list(entry.exchanges, exchange),
  }
}

function media(value: unknown): StoredProof['media'][number] {
  const entry = record(value)
  return {
    id: text(entry.id),
    kind: oneOf(entry.kind, ['video', 'screenshot', 'trace']),
    mime: oneOf(entry.mime, ['video/webm', 'image/png', 'application/json']),
    label: text(entry.label),
    bytes: amount(entry.bytes),
    sha256: text(entry.sha256),
    width: amount(entry.width),
    height: amount(entry.height),
    step: amount(entry.step),
  }
}

/** Read one stored proof. Throws when the shape is not the expected one. */
export function readProof(body: string): StoredProof {
  const proof = record(JSON.parse(body))
  return {
    id: text(proof.id),
    attempt: text(proof.attempt),
    caseId: text(proof.caseId),
    role: oneOf(proof.role, ['executor', 'reviewer']),
    round: amount(proof.round),
    ticketNumber: text(proof.ticketNumber),
    version: text(proof.version),
    base: oneOf(proof.base, ['A', 'B']),
    generation: amount(proof.generation),
    title: text(proof.title),
    agent: text(proof.agent),
    state: oneOf(proof.state, ['complete', 'interrupted']),
    status: oneOf(proof.status, ['passed', 'failed', 'unknown']),
    subject: text(proof.subject),
    expected: text(proof.expected),
    observed: text(proof.observed),
    caution: text(proof.caution),
    evidenceDigest: text(proof.evidenceDigest),
    started: text(proof.started),
    ended: text(proof.ended),
    preparation: list(proof.preparation, text),
    steps: list(proof.steps, step),
    media: list(proof.media, media),
    gaps: list(proof.gaps, text),
  }
}

/** Read the stored preferences, or the ones of a new vault. */
export function readSettings(body: string | undefined): ProofSettings {
  if (body === undefined) return { ...defaultSettings }
  const settings = record(JSON.parse(body))
  return {
    images: flag(settings.images),
    video: flag(settings.video),
    keepPassed: flag(settings.keepPassed),
    apiLog: flag(settings.apiLog),
    recordReproduction: flag(settings.recordReproduction),
    retentionDays: amount(settings.retentionDays),
    limitMegabytes: amount(settings.limitMegabytes),
  }
}
