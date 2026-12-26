/** What a person may do with the evidence. Everything is local and nothing is ever sent. */
import type { Missions } from './missions/engine.js'
import { Refusal } from './missions/model.js'
import {
  editProposal,
  proposalsOf,
  propose,
  readFormat,
  rerunRegression,
  resetDelivery,
  reviewProposal,
  saveDelivery,
} from './proofs/delivery.js'
import type { ProofVault } from './proofs/vault.js'
import { deliveryPage } from './views/delivery.js'
import { proofHref } from './views/proof-shared.js'

interface Call {
  desk: Missions
  vault: ProofVault
  form: URLSearchParams
  /** Attempt of the page that sent the form. */
  id: string
}
type Operation = (call: Call) => Promise<string> | string

const field = (form: URLSearchParams, name: string) => form.get(name) ?? ''
const text = (form: URLSearchParams) => field(form, 'text').replaceAll('\r\n', '\n')

/** An empty or partial number is refused by the vault, because it is not an integer. */
const integer = (value: string) => (/^\d{1,6}$/.test(value.trim()) ? Number(value) : Number.NaN)

const configure: Operation = ({ vault, form }) => {
  const on = (name: string) => form.get(name) === '1'
  vault.configure({
    images: on('images'),
    video: on('video'),
    keepPassed: on('keepPassed'),
    apiLog: on('apiLog'),
    recordReproduction: on('recordReproduction'),
    retentionDays: integer(field(form, 'retentionDays')),
    limitMegabytes: integer(field(form, 'limitMegabytes')),
  })
  return '?view=settings#provas'
}
const annotate: Operation = ({ vault, form, id }) => {
  const { caseId, id: proof } = vault.annotate(id, field(form, 'proof'), text(form))
  return proofHref(id, caseId, { proof }) + '#about'
}
const discard: Operation = ({ desk, vault, id }) => {
  if (!desk.attempt(id)) throw new Refusal('Não encontrei essa investigação.')
  vault.discard(id)
  return deliveryPage(id, '')
}

/** Save what is on the screen first, so that a download never differs from it. */
const save: Operation = ({ desk, form, id }) => {
  const format = field(form, 'format')
  const chosen = format && readFormat(format)
  saveDelivery(desk, id, {
    text: text(form),
    attachments: form.getAll('attachments'),
    digest: field(form, 'digest'),
  })
  return deliveryPage(id, chosen)
}
const reset: Operation = ({ desk, form, id }) => {
  resetDelivery(desk, id, field(form, 'digest'))
  return deliveryPage(id, '')
}

const proposalsPage = (id: string) => deliveryPage(id, '') + '#proposals'
/** The proposal must belong to the investigation of the page. */
function ownProposal({ desk, form, id }: Call) {
  const found = proposalsOf(desk, id).find((item) => item.id === field(form, 'proposal'))
  if (!found) throw new Refusal('Não encontrei essa proposta nesta investigação.')
  return found
}
const create: Operation = ({ desk, form, id }) => {
  const kind = field(form, 'kind')
  if (kind !== 'regression' && kind !== 'library')
    throw new Refusal('Escolha um tipo de proposta da lista.')
  propose(desk, id, field(form, 'case'), kind)
  return proposalsPage(id)
}
/** The decision applies to the text that is on the screen, so a change is saved before it. */
const review: Operation = (call) => {
  const { desk, form, id } = call
  const { id: proposal, text: known } = ownProposal(call)
  const decision = field(form, 'decision')
  if (!['', 'accepted', 'rejected'].includes(decision))
    throw new Refusal('Escolha uma das respostas.')
  let digest = field(form, 'digest')
  if (text(form).trim() !== known.trim())
    digest = editProposal(desk, proposal, { text: text(form), digest }).digest
  if (decision === 'accepted' || decision === 'rejected')
    reviewProposal(desk, proposal, { decision, digest, note: '' })
  return proposalsPage(id)
}
const rerun: Operation = async (call) => {
  await rerunRegression(call.desk, ownProposal(call).id)
  return proposalsPage(call.id)
}

const operations: ReadonlyMap<string, Operation> = new Map<string, Operation>([
  ['proof-settings', configure],
  ['proof-annotate', annotate],
  ['proof-discard', discard],
  ['mission-delivery-save', save],
  ['mission-delivery-reset', reset],
  ['mission-proposal-create', create],
  ['mission-proposal-review', review],
  ['mission-proposal-rerun', rerun],
])

/** Recognise commands that need the proof vault of this product. */
export const isProofOperation = (op: string) => operations.has(op)

/** Apply one operation of this closed list. Undefined when the evidence is turned off. */
export function operateProof(desk: Missions, form: URLSearchParams) {
  const vault = desk.proofs
  return vault && operations.get(field(form, 'op'))?.({ desk, vault, form, id: field(form, 'id') })
}
