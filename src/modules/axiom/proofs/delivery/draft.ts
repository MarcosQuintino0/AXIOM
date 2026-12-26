/* The text and the selection of a person, kept in the private area of the proofs. */
import { isRecord } from '../../../../contracts/record.js'
import { Refusal } from '../../missions/model.js'
import { sha256 } from '../../missions/store.js'
import { isLive } from '../../missions/store-attempts.js'
import { protect } from '../protect.js'
import { type Attachment, attachmentsOf } from './attachments.js'
import { type Origin, originOf } from './compare.js'
import { type Description, descriptionOf, draftText } from './describe.js'
import { type Material, vaultOf } from './material.js'
import type { DeliveryDesk, DeliveryView } from './model.js'
import { checkLinks } from './privacy.js'

const maxText = 20_000

interface Saved {
  text: string
  attachments: string[]
  /** Digest of the evidence that the person had in front of them. */
  basis: string
}

function readSaved(body: string | undefined): Saved | undefined {
  if (body === undefined) return undefined
  const value: unknown = JSON.parse(body)
  if (!isRecord(value) || typeof value.text !== 'string') return undefined
  const attachments = Array.isArray(value.attachments) ? value.attachments : []
  return {
    text: value.text,
    basis: String(value.basis),
    attachments: attachments.filter((entry) => typeof entry === 'string'),
  }
}

const keyOf = (attempt: string) => `${attempt}.draft`

const evidenceOf = ({ attempt, cases }: Material) => [
  attempt.id,
  attempt.status,
  attempt.outcome,
  attempt.review,
  attempt.limits,
  cases.map(({ view, status, executions }) => [
    view.spec.id,
    status,
    executions.map(({ result, proof }) => [result.digest, proof?.id]),
  ]),
]

/**
 * Changes with the evidence and the conclusion, and not when an old media file expires. A retest
 * also covers its origin, so a draft saved before this rule asks for a new reading. The basis of
 * an investigation did not change.
 */
const basisOf = (material: Material, origin: Origin | undefined) =>
  sha256(
    JSON.stringify([
      ...evidenceOf(material),
      ...(origin ? [origin.problem, origin.material && evidenceOf(origin.material)] : []),
    ]),
  )

/** What the person sees and exactly what an export uses. */
export interface Draft {
  material: Material
  described: Description
  view: DeliveryView
  selected: Attachment[]
}

function blockersOf({ attempt, cases }: Material, origin: Origin | undefined): string[] {
  const blockers: string[] = []
  if (isLive(attempt.status)) blockers.push('Espere a investigação terminar para exportar.')
  else if (attempt.status !== 'ended')
    blockers.push('A investigação parou antes do parecer. Não há resultado para entregar.')
  const changed = cases.filter((item) => item.tampered).map((item) => item.view.spec.id)
  if (changed.length > 0)
    blockers.push(
      `A evidência de ${changed.join(', ')} foi alterada depois do registro ou está incompleta.`,
    )
  if (origin?.problem) blockers.push(origin.problem)
  return blockers
}

/** Read the saved draft, or prepare one from the evidence. Nothing is written. */
export function draftOf(desk: DeliveryDesk, material: Material): Draft {
  const { attempt } = material
  const saved = readSaved(vaultOf(desk).recall('deliveries', keyOf(attempt.id)))
  const described = descriptionOf(desk, material)
  const origin = originOf(desk, material)
  const basis = basisOf(material, origin)
  const all = attachmentsOf(material)
  const wanted = new Set(saved?.attachments)
  const selected = all.filter(
    (item) => item.available && (saved ? wanted.has(item.id) : item.suggested),
  )
  const chosen = new Set(selected.map((item) => item.id))
  const text = protect(saved?.text ?? draftText(material, described))
  return {
    material,
    described,
    selected,
    view: {
      attempt: attempt.id,
      title: protect(attempt.title),
      ticketNumber: attempt.ticketNumber,
      version: attempt.version,
      text,
      edited: saved !== undefined,
      outdated: saved !== undefined && saved.basis !== basis,
      digest: sha256(JSON.stringify([basis, text, [...chosen]])),
      ready: attempt.status === 'ended',
      blockers: blockersOf(material, origin),
      ...described,
      attachments: all.map(({ id, caseId, label, kind, bytes, available, note }) => ({
        id,
        caseId,
        label,
        kind,
        bytes,
        available,
        note,
        selected: chosen.has(id),
      })),
    },
  }
}

/** Refuse an action over a content that is not the one the person was looking at. */
export function sameDigest(current: string, given: string): void {
  if (current !== given)
    throw new Refusal('O conteúdo mudou desde a sua leitura. Confira a página e tente de novo.')
}

/** Downloading the suggested selection must not turn it into a manual revision. */
function automatic(view: DeliveryView, text: string, ids: string[]): boolean {
  if (view.edited || text !== view.text.trim()) return false
  const selected = new Set(ids)
  return view.attachments.every((item) => item.selected === selected.has(item.id))
}

/** Keep the text and the selection. An attachment of another attempt is refused. */
export function keepDraft(
  desk: DeliveryDesk,
  material: Material,
  input: { text: string; attachments: string[]; digest: string },
): void {
  const { view } = draftOf(desk, material)
  sameDigest(view.digest, input.digest)
  const text = input.text.replaceAll('\r\n', '\n').trim()
  if (text.length === 0 || text.length > maxText)
    throw new Refusal(`O texto precisa ter de 1 a ${maxText.toLocaleString('pt-BR')} caracteres.`)
  checkLinks(text)
  const known = new Set(view.attachments.filter((item) => item.available).map((item) => item.id))
  if (input.attachments.some((id) => !known.has(id)))
    throw new Refusal('Um dos anexos não está disponível nesta investigação.')
  if (automatic(view, text, input.attachments)) return
  const saved: Saved = {
    text: protect(text),
    attachments: [...new Set(input.attachments)],
    basis: basisOf(material, originOf(desk, material)),
  }
  vaultOf(desk).keep('deliveries', keyOf(material.attempt.id), JSON.stringify(saved))
}

/** Go back to the text and the selection prepared from the evidence. */
export function dropDraft(desk: DeliveryDesk, material: Material, digest: string): void {
  sameDigest(draftOf(desk, material).view.digest, digest)
  vaultOf(desk).keep('deliveries', keyOf(material.attempt.id), 'null')
}
