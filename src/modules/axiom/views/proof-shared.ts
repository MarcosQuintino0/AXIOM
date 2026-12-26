/** Addresses, names and choices shared by the evidence pages of Mercado Demo. */
import { href, mark } from '../design/components.js'
import { plural } from '../format.js'
import { placedHref } from '../list-place.js'
import type { AttemptView, CaseView } from '../missions/model.js'
import { matches } from '../proofs/delivery/material.js'
import type { Proof, ProofMedia } from '../proofs/model.js'
import { caseMark, decisive } from './case-shared.js'
import type { Props } from './props.js'

export { everyCase } from './case-shared.js'

/** The evidence of this product. Undefined while the operator did not turn it on. */
export const vaultOf = ({ space }: Pick<Props, 'space'>) => space.options.desk?.proofs

/** Open the review page of this attempt. */
export const deliveryHref = (id: string) => href('mission-delivery', { id })
/** Evidence of one case. Without a proof, the page chooses the one that explains the result. */
export const proofHref = (
  id: string,
  caseId: string,
  query: { proof?: string; shot?: string } = {},
  params = new URLSearchParams(),
) => placedHref(params, 'mission-proof', { id, case: caseId, ...query })
/** Bytes of one file. The server only looks inside the attempt of the address. */
export const mediaHref = (id: string, media: string, download = false) =>
  href('proof-media', { id, media, ...(download ? { download: 1 } : {}) })

const isReady = ({ state }: ProofMedia) => state === 'available'
/** The recording first, then the images in the order of the steps. */
export function visuals({ media }: Proof) {
  const images = media.filter((item) => item.kind === 'screenshot')
  return [
    ...media.filter((item) => item.kind === 'video'),
    ...images.toSorted((a, b) => a.step - b.step),
  ].filter(isReady)
}
/** The image that shows how the execution ended. */
export const lastImage = (proof: Proof) =>
  visuals(proof).findLast((item) => item.kind === 'screenshot')

/** A finding may only use the recording of the exact execution that supplied the values. */
export function matchingProof(attempt: AttemptView, item: CaseView, proofs: Proof[]) {
  const result = decisive(item)
  return result && proofs.find((proof) => matches(attempt, result, proof))
}

/** The proof of the execution that explains the result of the case, or the newest complete one. */
export function mainProof(item: CaseView, proofs: Proof[]) {
  const own = proofs.filter((proof) => proof.caseId === item.spec.id)
  const digest = decisive(item)?.digest
  const complete = own.filter((proof) => proof.state === 'complete')
  return complete.find((proof) => proof.evidenceDigest === digest) ?? complete.at(-1) ?? own.at(-1)
}

/** What this execution was, in words. Only a case that ended as a failure has a reproduction. */
export function roundName(
  { state, role, round, reproduces }: Proof,
  status: CaseView['status'] | undefined,
) {
  if (state === 'interrupted') return 'Parte gravada antes da queda'
  if (role === 'reviewer') return round > 1 ? `Revisor, rodada ${round}` : 'Revisor'
  if (reproduces) return status === 'failed' ? 'Reprodução' : 'Repetição do teste'
  return round > 1 ? `Execução ${round}` : 'Execução original'
}

/** Distinguish a partial recording. A case without conclusion never shows a raw difference. */
export function proofMark({ state, status }: Proof, final: CaseView['status'] | undefined) {
  if (final === 'unknown') return caseMark(final, false)
  return state === 'interrupted' ? mark('idle', 'minus', 'Interrompida') : caseMark(status, false)
}

/** What was recorded, such as `1 vídeo, 4 imagens`. */
export function recorded(proof: Proof) {
  const ready = visuals(proof)
  const videos = ready.filter((item) => item.kind === 'video').length
  const images = ready.length - videos
  const parts = [
    videos && plural(videos, 'vídeo', 'vídeos'),
    images && plural(images, 'imagem', 'imagens'),
  ].filter(Boolean)
  return parts.join(', ') || 'Só dados, sem imagem'
}

/** Size of a file for the person, such as `1,4 MB`. */
export function sizeOf(bytes: number) {
  const units = bytes < 1024 * 1024 ? ([1024, 'KB'] as const) : ([1024 * 1024, 'MB'] as const)
  const value = Math.max(bytes / units[0], 0.1)
  return `${value.toLocaleString('pt-BR', { maximumFractionDigits: value < 10 ? 1 : 0 })} ${units[1]}`
}
