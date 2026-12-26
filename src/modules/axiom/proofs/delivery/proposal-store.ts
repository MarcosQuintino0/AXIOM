import { isRecord } from '../../../../contracts/record.js'
import { sha256 } from '../../missions/store.js'
import { oneOf } from '../../missions/store-decode.js'
import type { Vault } from './material.js'
import type { Proposal, ProposalRun } from './model.js'

/** What is kept. The digest and the blockers are computed when it is read. */
export type StoredProposal = Omit<Proposal, 'digest' | 'blockers'>

const area = 'deliveries'
type TextField = Exclude<keyof StoredProposal, 'kind' | 'state' | 'runs'>

const invalid = () => new Error('Invalid stored proposal')

function textOf(value: Record<string, unknown>, name: TextField | keyof ProposalRun): string {
  const found = value[name]
  if (typeof found !== 'string') throw invalid()
  return found
}

function readRun(value: unknown): ProposalRun {
  if (!isRecord(value)) throw invalid()
  return {
    version: textOf(value, 'version'),
    wanted: oneOf(value.wanted, ['passed', 'failed']),
    status: oneOf(value.status, ['passed', 'failed', 'unknown']),
    expected: textOf(value, 'expected'),
    observed: textOf(value, 'observed'),
    time: textOf(value, 'time'),
  }
}

function decode(body: string): StoredProposal {
  const value: unknown = JSON.parse(body)
  if (!isRecord(value) || !Array.isArray(value.runs)) throw invalid()
  const text = (name: TextField) => textOf(value, name)
  return {
    id: text('id'),
    attempt: text('attempt'),
    caseId: text('caseId'),
    kind: oneOf(value.kind, ['regression', 'library']),
    title: text('title'),
    text: text('text'),
    content: text('content'),
    state: oneOf(value.state, ['pending', 'accepted', 'rejected']),
    created: text('created'),
    reviewed: text('reviewed'),
    note: text('note'),
    runs: value.runs.map(readRun),
  }
}

/** Covers everything that a person reads before deciding. */
export const digestOf = (entry: StoredProposal): string => {
  const { id, kind, title, text, content, state, runs } = entry
  // Lists have a fixed order, which the fields of an object may lose when they are read back.
  const seen = runs.map((run) => [
    run.version,
    run.wanted,
    run.status,
    run.expected,
    run.observed,
    run.time,
  ])
  return sha256(JSON.stringify([id, kind, title, text, content, state, seen]))
}

/** Read one proposal, or undefined when it does not exist. */
export function loadProposal(vault: Vault, id: string): StoredProposal | undefined {
  // Only an ID that exists is read, so a typed address never becomes a file name.
  if (!/\.(?:regression|library)\./.test(id) || !vault.keys(area).includes(id)) return undefined
  const body = vault.recall(area, id)
  return body === undefined ? undefined : decode(body)
}

/** Write a proposal, replacing its earlier state. */
export function storeProposal(vault: Vault, entry: StoredProposal): void {
  vault.keep(area, entry.id, JSON.stringify(entry))
}

/** Proposals of an attempt, oldest first. */
export const storedProposals = (vault: Vault, attempt: string): StoredProposal[] =>
  vault
    .keys(area)
    .filter((key) => key.startsWith(`${attempt}.`))
    .flatMap((key) => loadProposal(vault, key) ?? [])
    .sort((left, right) => left.created.localeCompare(right.created))
