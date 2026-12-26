/**
 * Delivery of an investigation: a person reviews the text, chooses the files and exports them.
 * Everything is local. No function here sends anything or approves anything by itself.
 */
import { Refusal } from '../missions/model.js'
import { comparisonOf } from './delivery/compare.js'
import { ContentReader } from './delivery/content.js'
import { type Draft, draftOf, dropDraft, keepDraft, sameDigest } from './delivery/draft.js'
import { withoutOpinions } from './delivery/limits.js'
import { materialOf, needMaterial, vaultOf } from './delivery/material.js'
import type {
  DeliveryDesk,
  DeliveryFile,
  DeliveryFormat,
  DeliveryView,
  RetestComparison,
} from './delivery/model.js'
import { packageOf } from './delivery/package.js'
import { pdfOf } from './delivery/pdf.js'
import { reportOf } from './delivery/report.js'
import { wordOf } from './delivery/word.js'

export type {
  DeliveryAttachment,
  DeliveryDesk,
  DeliveryFile,
  DeliveryFormat,
  DeliveryView,
  Proposal,
  RetestComparison,
} from './delivery/model.js'
export {
  editProposal,
  exportProposal,
  proposalOptions,
  proposalsOf,
  propose,
  rerunRegression,
  reviewProposal,
} from './delivery/proposals.js'

const formats = ['summary', 'pdf', 'word', 'zip'] as const

/** Read a format typed in an address. */
export function readFormat(value: string): DeliveryFormat {
  const found = formats.find((format) => format === value)
  if (!found) throw new Refusal('Escolha um formato da lista.')
  return found
}

/** The delivery as the person reviews it, or undefined without proofs. */
export function deliveryView(desk: DeliveryDesk, attempt: string): DeliveryView | undefined {
  const material = materialOf(desk, attempt)
  return material && draftOf(desk, material).view
}

/** Keep the reviewed text and the selected files. */
export function saveDelivery(
  desk: DeliveryDesk,
  attempt: string,
  input: { text: string; attachments: string[]; digest: string },
): DeliveryView {
  const material = needMaterial(desk, attempt)
  keepDraft(desk, material, input)
  return draftOf(desk, material).view
}

/** Go back to the text and the files suggested from the evidence. */
export function resetDelivery(desk: DeliveryDesk, attempt: string, digest: string): DeliveryView {
  const material = needMaterial(desk, attempt)
  dropDraft(desk, material, digest)
  return draftOf(desk, material).view
}

/** What a retest proves about the failure that it repeats. */
export const retestComparison = (
  desk: DeliveryDesk,
  retest: string,
): RetestComparison | undefined => comparisonOf(desk, retest)

async function write(desk: DeliveryDesk, reviewed: Draft, format: DeliveryFormat) {
  const { selected, material } = reviewed
  const view = reviewed.view.edited
    ? withoutOpinions(reviewed.view, material.attempt)
    : reviewed.view
  const draft = { ...reviewed, view }
  const name = `chamado-${view.ticketNumber}-${view.attempt}`
  if (format === 'summary')
    return {
      name: `${name}-resumo.txt`,
      type: 'text/plain; charset=utf-8',
      body: Buffer.from(view.text + '\n'),
    }
  const reader = new ContentReader(vaultOf(desk), selected)
  const created = new Date().toISOString()
  const report = reportOf(draft, reader, created)
  if (format === 'word')
    return {
      name: `${name}.docx`,
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      body: wordOf(report),
    }
  const pdf = await pdfOf(report)
  if (format === 'pdf') return { name: `${name}.pdf`, type: 'application/pdf', body: pdf }
  const body = packageOf(draft, reader, { pdf, created })
  return { name: `${name}.zip`, type: 'application/zip', body }
}

let last: Promise<unknown> = Promise.resolve()

/**
 * Export exactly what was reviewed. Exports run one at a time, because each one keeps its files
 * in memory.
 */
export function exportDelivery(
  desk: DeliveryDesk,
  attempt: string,
  format: DeliveryFormat,
  digest: string,
): Promise<DeliveryFile> {
  const work = last.then(() => {
    const draft = draftOf(desk, needMaterial(desk, attempt))
    sameDigest(draft.view.digest, digest)
    const [blocker] = draft.view.blockers
    if (blocker) throw new Refusal(blocker)
    if (draft.view.outdated)
      throw new Refusal('A evidência mudou depois da edição. Revise o texto e salve de novo.')
    return write(desk, draft, format)
  })
  last = work.catch(() => undefined)
  return work
}
